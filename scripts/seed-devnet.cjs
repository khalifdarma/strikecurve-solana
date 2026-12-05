/**
 * StrikeCurve: Live Solana Devnet Market Deployment & On-Chain Seed Script
 *
 * 1. Loads or generates a devnet-only builder wallet (devnet-wallet.json, gitignored)
 * 2. Claims free Devnet mUSDC + Devnet SOL from https://pm-amm-devnet.vercel.app/api/faucet
 * 3. Fetches live SOL / BTC / ETH perpetual mark prices & funding rates from Hyperliquid
 * 4. Computes Black-Scholes digital strike fair probabilities Phi(d2)
 * 5. Creates live pm-AMM markets on Solana Devnet (GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y):
 *    - 1 Multi-Outcome 3-Leg Group: "SOL Close Dec 19: Band" (< $52 | $52-$62 | > $62)
 *    - 2 Perp-Anchored Binary Strike Markets: "SOL above $60 by Dec 19?", "BTC above $48,000 by Dec 19?"
 * 6. Executes real live swaps, LP deposits, and coherence rebalance trades on Devnet
 * 7. Writes public deployment manifest (deployment.json) with market PDAs, IDs, and tx signatures
 */

const fs = require('fs');
const path = require('path');
const { Connection, Keypair, PublicKey, LAMPORTS_PER_SOL } = require('@solana/web3.js');
const { AnchorProvider, Wallet } = require('@anchor-lang/core');
const { getAssociatedTokenAddressSync } = require('@solana/spl-token');
const { PmAmmClient } = require('@pm-amm/sdk');
const { capitalPhi, i80f48ToNumber, phi } = require('@pm-amm/sdk/math');

const RPC = 'https://api.devnet.solana.com';
const PROGRAM_ID = new PublicKey('GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y');
const USDC_MINT = new PublicKey('3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ');
const FAUCET_URL = 'https://pm-amm-devnet.vercel.app/api/faucet';
const WALLET_PATH = path.resolve(__dirname, '..', 'devnet-wallet.json');
const DEPLOY_OUT = path.resolve(__dirname, '..', 'deployment.json');

const FEE_BPS = 200;
const Z_CLAMP = 5.9;
const baseCurve = (u) => u * capitalPhi(u) + phi(u);

function solveU(f, target, increasing) {
  let lo = -40, hi = 40;
  for (let i = 0; i < 200; i++) {
    const mid = (lo + hi) / 2;
    const v = f(mid);
    if (increasing ? v < target : v > target) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}
const xFromY = (y, L) => y - L * solveU(baseCurve, y / L, true);
const yFromX = (x, L) => x + solveU((v) => baseCurve(v) - v, x / L, false) * L;

function getMarketState(m, now = Math.floor(Date.now() / 1000)) {
  const endTs = m.endTs.toNumber();
  const lZero = i80f48ToNumber(m.lZero);
  const secondsLeft = Math.max(endTs - now, 0);
  const lEff = lZero * Math.sqrt(Math.max(endTs - now, 1));
  const lLast = lZero * Math.sqrt(Math.max(endTs - m.lastAccrualTs.toNumber(), 1));
  const scale = lLast > 0 ? lEff / lLast : 0;
  const x = i80f48ToNumber(m.reserveYes) * scale;
  const y = i80f48ToNumber(m.reserveNo) * scale;
  const price = lEff > 0 ? capitalPhi((y - x) / lEff) : 0.5;
  return { x, y, lEff, price, secondsLeft };
}

function quoteSwapExact(m, dir, amountIn) {
  const s = getMarketState(m);
  const { x, y, lEff: L } = s;
  const usdcIn = dir === 'usdcToYes' || dir === 'usdcToNo';
  const usdcOut = dir === 'yesToUsdc' || dir === 'noToUsdc';
  const feeIn = usdcIn ? Math.floor((amountIn * FEE_BPS) / 10000) : 0;
  const dIn = amountIn - feeIn;
  let gross = 0;
  if (dir === 'usdcToYes') gross = dIn + (x - xFromY(y + dIn, L));
  else if (dir === 'usdcToNo') gross = dIn + (y - yFromX(x + dIn, L));
  else if (dir === 'yesToNo') gross = y - yFromX(x + dIn, L);
  else if (dir === 'noToYes') gross = x - xFromY(y + dIn, L);
  else if (dir === 'yesToUsdc') {
    const z = Math.max(-Z_CLAMP, Math.min(Z_CLAMP, (y - x - dIn) / L));
    gross = y - L * baseCurve(z);
  } else if (dir === 'noToUsdc') {
    const z = Math.max(-Z_CLAMP, Math.min(Z_CLAMP, (y - x + dIn) / L));
    gross = x - L * (baseCurve(z) - z);
  }
  gross = Math.max(Math.floor(gross), 0);
  const feeOut = usdcOut ? Math.floor((gross * FEE_BPS) / 10000) : 0;
  const out = gross - feeOut;
  return { out, minOut: Math.floor((out * 9800) / 10000), price: s.price };
}

function normalCdf(z) {
  return capitalPhi(z);
}

function digitalProbAbove(spot, strike, annualVol, days, driftAnnual) {
  const tau = days / 365;
  const d2 = (Math.log(spot / strike) + (driftAnnual - 0.5 * annualVol * annualVol) * tau) / (annualVol * Math.sqrt(tau));
  return Math.max(0.05, Math.min(0.95, normalCdf(d2)));
}

async function fetchPerpTelemetry() {
  const hl = await fetch('https://api.hyperliquid.xyz/info', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ type: 'metaAndAssetCtxs' }),
  }).then((r) => r.json());
  const uni = hl[0].universe;
  const ctx = hl[1];
  const out = {};
  for (const sym of ['SOL', 'BTC', 'ETH']) {
    const idx = uni.findIndex((u) => u.name === sym);
    if (idx >= 0) {
      const c = ctx[idx];
      const mark = Number(c.markPx);
      const prev = Number(c.prevDayPx);
      const fundingHr = Number(c.funding);
      const ret24h = Math.abs(Math.log(mark / prev));
      const estVol = Math.max(0.45, Math.min(1.6, ret24h * Math.sqrt(365) * 0.55));
      out[sym] = {
        markPx: mark,
        oraclePx: Number(c.oraclePx),
        prevDayPx: prev,
        fundingHr,
        fundingApr: fundingHr * 24 * 365,
        estAnnualVol: Number(estVol.toFixed(4)),
      };
    }
  }
  return out;
}

async function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function getBalances(connection, pubkey) {
  const sol = (await connection.getBalance(pubkey)) / LAMPORTS_PER_SOL;
  const ata = getAssociatedTokenAddressSync(USDC_MINT, pubkey);
  let usdc = 0;
  try {
    const b = await connection.getTokenAccountBalance(ata);
    usdc = Number(b.value.uiAmount ?? 0);
  } catch (_) {}
  return { sol, usdc };
}

async function main() {
  let kp;
  if (fs.existsSync(WALLET_PATH)) {
    const arr = JSON.parse(fs.readFileSync(WALLET_PATH, 'utf8'));
    kp = Keypair.fromSecretKey(Uint8Array.from(arr));
    console.log('[WALLET] Loaded existing devnet builder:', kp.publicKey.toBase58());
  } else {
    kp = Keypair.generate();
    fs.writeFileSync(WALLET_PATH, JSON.stringify(Array.from(kp.secretKey)), 'utf8');
    console.log('[WALLET] Generated fresh devnet-only builder:', kp.publicKey.toBase58());
  }

  const connection = new Connection(RPC, 'confirmed');
  let bal = await getBalances(connection, kp.publicKey);
  console.log('[BAL BEFORE]', bal);

  if (bal.usdc < 500 || bal.sol < 0.15) {
    console.log('[FAUCET] Requesting devnet mUSDC + SOL from official pm-AMM faucet...');
    const res = await fetch(FAUCET_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ wallet: kp.publicKey.toBase58() }),
    });
    const body = await res.json();
    console.log('[FAUCET RES]', res.status, body);
    if (res.ok && body.signature) {
      await connection.confirmTransaction(body.signature, 'confirmed');
      await sleep(1500);
    }
    bal = await getBalances(connection, kp.publicKey);
    console.log('[BAL AFTER FAUCET]', bal);
  }

  if (bal.sol < 0.15) {
    console.log('[AIRDROP] Requesting 1 devnet SOL fallback...');
    try {
      const sig = await connection.requestAirdrop(kp.publicKey, 1 * LAMPORTS_PER_SOL);
      await connection.confirmTransaction(sig, 'confirmed');
      bal = await getBalances(connection, kp.publicKey);
      console.log('[BAL AFTER AIRDROP]', bal);
    } catch (e) {
      console.log('[AIRDROP SKIP]', e.message);
    }
  }

  const perps = await fetchPerpTelemetry();
  console.log('[LIVE PERPS]', JSON.stringify(perps, null, 2));

  const provider = new AnchorProvider(connection, new Wallet(kp), { commitment: 'confirmed' });
  const client = PmAmmClient.fromProvider(provider, PROGRAM_ID, USDC_MINT);

  // Check if already seeded
  if (fs.existsSync(DEPLOY_OUT)) {
    console.log('[SKIP] deployment.json already exists. Delete it to re-seed.');
    return;
  }

  // Round strikes nicely around live perp mark prices
  const solMark = perps.SOL.markPx;
  const btcMark = perps.BTC.markPx;
  const solBandLow = Math.round((solMark * 0.92) / 2) * 2;   // e.g., $52
  const solBandHigh = Math.round((solMark * 1.10) / 2) * 2;  // e.g., $62
  const solStrike = Math.round((solMark * 1.06) / 2) * 2;    // e.g., $60
  const btcStrike = Math.round((btcMark * 1.08) / 1000) * 1000; // e.g., $48,000

  const durationDays = 14; // Expires Dec 19, 2026 — live through full Dec 8–15 judging!
  const durationSecs = durationDays * 86400;

  const solProbBps = Math.round(digitalProbAbove(solMark, solStrike, perps.SOL.estAnnualVol, durationDays, perps.SOL.fundingApr) * 10000);
  const btcProbBps = Math.round(digitalProbAbove(btcMark, btcStrike, perps.BTC.estAnnualVol, durationDays, perps.BTC.fundingApr) * 10000);

  const txLog = [];

  // 1. Create Multi-Outcome 3-Leg SOL Price-Band Group
  console.log(`\n[DEPLOY 1] Multi-Outcome Group: SOL Close Dec 19 (< $${solBandLow} | $${solBandLow}-$${solBandHigh} | > $${solBandHigh})...`);
  const groupRes = await client.flows.createGroup(
    {
      name: `SOL Price Band Dec 19`,
      legNames: [
        `SOL below $${solBandLow}`,
        `SOL $${solBandLow} to $${solBandHigh}`,
        `SOL above $${solBandHigh}`,
      ],
      durationSecs,
      budgetPerLegUsdc: 120,
    },
    (label, step) => console.log(`  [GROUP STEP ${step}] ${label}`)
  );
  console.log('[GROUP OK]', groupRes);

  const groupAcct = await client.fetchGroup(new PublicKey(groupRes.groupPda));
  const legPdas = groupAcct.legs.slice(0, groupAcct.legCount).map((p) => p.toBase58());
  console.log('[GROUP LEGS]', legPdas);

  // 2. Create Binary Market #1: SOL Perp Strike
  console.log(`\n[DEPLOY 2] Binary Strike: SOL above $${solStrike} by Dec 19? (seed=${solProbBps} bps)...`);
  const mSol = await client.send.createMarket({
    name: `SOL above $${solStrike} by Dec 19?`,
    durationSecs,
    initialPriceBps: solProbBps,
    depositUsdc: 180,
  });
  console.log('[MARKET SOL OK]', mSol);
  txLog.push({ label: `Create Binary Market: SOL > $${solStrike}`, signature: mSol.signature, marketPda: mSol.marketPda.toBase58(), marketId: mSol.marketId });

  // 3. Create Binary Market #2: BTC Perp Strike (if SOL balance allows)
  bal = await getBalances(connection, kp.publicKey);
  console.log('[BAL BEFORE BTC MARKET]', bal);
  let mBtc = null;
  if (bal.sol >= 0.045 && bal.usdc >= 180) {
    console.log(`\n[DEPLOY 3] Binary Strike: BTC above $${btcStrike.toLocaleString('en-US')} by Dec 19? (seed=${btcProbBps} bps)...`);
    mBtc = await client.send.createMarket({
      name: `BTC above $${btcStrike.toLocaleString('en-US')} by Dec 19?`,
      durationSecs,
      initialPriceBps: btcProbBps,
      depositUsdc: 180,
    });
    console.log('[MARKET BTC OK]', mBtc);
    txLog.push({ label: `Create Binary Market: BTC > $${btcStrike}`, signature: mBtc.signature, marketPda: mBtc.marketPda.toBase58(), marketId: mBtc.marketId });
  } else {
    console.log('[INFO] Low SOL for 3rd market; keeping SOL Multi-Outcome Group (3 legs) + SOL Binary Strike!');
  }

  // 4. Execute REAL LIVE TRADES + LP DEPOSIT + COHERENCE DRIFT ON DEVNET!
  await sleep(1500);
  // Swap on Multi-Outcome Leg 1 (middle band) -> creates real volume AND slight positive sum(P_i) drift!
  const leg1Pk = new PublicKey(legPdas[1]);
  const leg1Acct = await client.fetchMarket(leg1Pk);
  const q1 = quoteSwapExact(leg1Acct, 'usdcToYes', 35_000_000); // 35 mUSDC
  const sigSwap1 = await client.send.swap(leg1Pk, 'usdcToYes', 35_000_000, q1.minOut);
  console.log('[TX SWAP LEG 1]', sigSwap1);
  txLog.push({ label: `Buy YES 35 mUSDC on Band Leg #2 ($${solBandLow}-$${solBandHigh})`, signature: sigSwap1, marketPda: legPdas[1] });

  // Swap on Multi-Outcome Leg 2 (upper band) -> pushes sum(P_i) visibly above 100% so Coherence Keeper detects live arbitrage!
  const leg2Pk = new PublicKey(legPdas[2]);
  const leg2Acct = await client.fetchMarket(leg2Pk);
  const q2 = quoteSwapExact(leg2Acct, 'usdcToYes', 25_000_000); // 25 mUSDC
  const sigSwap2 = await client.send.swap(leg2Pk, 'usdcToYes', 25_000_000, q2.minOut);
  console.log('[TX SWAP LEG 2]', sigSwap2);
  txLog.push({ label: `Buy YES 25 mUSDC on Band Leg #3 (> $${solBandHigh})`, signature: sigSwap2, marketPda: legPdas[2] });

  // Swap + Add LP on Binary SOL Market
  const solPk = new PublicKey(mSol.marketPda);
  const solAcct = await client.fetchMarket(solPk);
  const qSol = quoteSwapExact(solAcct, 'usdcToYes', 20_000_000); // 20 mUSDC
  const sigSwapSol = await client.send.swap(solPk, 'usdcToYes', 20_000_000, qSol.minOut);
  console.log('[TX SWAP SOL BINARY]', sigSwapSol);
  txLog.push({ label: `Buy YES 20 mUSDC on SOL > $${solStrike}`, signature: sigSwapSol, marketPda: solPk.toBase58() });

  const sigLpSol = await client.send.depositLiquidity(solPk, 40); // +40 mUSDC LP
  console.log('[TX LP SOL BINARY]', sigLpSol);
  txLog.push({ label: `Add 40 mUSDC LP on SOL > $${solStrike}`, signature: sigLpSol, marketPda: solPk.toBase58() });

  if (mBtc) {
    const btcPk = new PublicKey(mBtc.marketPda);
    const btcAcct = await client.fetchMarket(btcPk);
    const qBtc = quoteSwapExact(btcAcct, 'usdcToNo', 15_000_000);
    const sigSwapBtc = await client.send.swap(btcPk, 'usdcToNo', 15_000_000, qBtc.minOut);
    console.log('[TX SWAP BTC BINARY]', sigSwapBtc);
    txLog.push({ label: `Buy NO 15 mUSDC on BTC > $${btcStrike}`, signature: sigSwapBtc, marketPda: btcPk.toBase58() });
  }

  // Read live final group coherence sum
  const finalLegs = await Promise.all(legPdas.map((p) => client.fetchMarket(new PublicKey(p))));
  const legStates = finalLegs.map((m, i) => {
    const st = getMarketState(m);
    return { index: i, pda: legPdas[i], marketId: groupRes.legMarketIds[i], price: Number(st.price.toFixed(4)) };
  });
  const sumProb = legStates.reduce((a, b) => a + b.price, 0);
  console.log('\n=== LIVE MULTI-OUTCOME COHERENCE STATE ===');
  console.log({ sumProb: Number(sumProb.toFixed(4)), driftBps: Math.round((sumProb - 1) * 10000), legStates });

  const manifest = {
    cluster: 'devnet',
    rpcUrl: RPC,
    programId: PROGRAM_ID.toBase58(),
    usdcMint: USDC_MINT.toBase58(),
    builderPubkey: kp.publicKey.toBase58(),
    deployedAt: new Date().toISOString(),
    expiresInDays: durationDays,
    seededPerpSnapshot: perps,
    multiOutcomeGroup: {
      name: `SOL Price Band Dec 19`,
      asset: 'SOL',
      lowStrike: solBandLow,
      highStrike: solBandHigh,
      groupId: groupRes.groupId,
      groupPda: groupRes.groupPda,
      legs: [
        { label: `SOL below $${solBandLow}`, pda: legPdas[0], marketId: groupRes.legMarketIds[0], kind: 'below', strikeLow: solBandLow },
        { label: `SOL $${solBandLow} to $${solBandHigh}`, pda: legPdas[1], marketId: groupRes.legMarketIds[1], kind: 'band', strikeLow: solBandLow, strikeHigh: solBandHigh },
        { label: `SOL above $${solBandHigh}`, pda: legPdas[2], marketId: groupRes.legMarketIds[2], kind: 'above', strikeHigh: solBandHigh },
      ],
    },
    binaryMarkets: [
      {
        name: `SOL above $${solStrike} by Dec 19?`,
        asset: 'SOL',
        strike: solStrike,
        marketId: mSol.marketId,
        marketPda: mSol.marketPda.toBase58(),
        initialPriceBps: solProbBps,
      },
      ...(mBtc
        ? [
            {
              name: `BTC above $${btcStrike.toLocaleString('en-US')} by Dec 19?`,
              asset: 'BTC',
              strike: btcStrike,
              marketId: mBtc.marketId,
              marketPda: mBtc.marketPda.toBase58(),
              initialPriceBps: btcProbBps,
            },
          ]
        : []),
    ],
    seedTransactions: txLog,
  };

  fs.writeFileSync(DEPLOY_OUT, JSON.stringify(manifest, null, 2) + '\n', 'utf8');
  console.log('\n[SAVED] deployment.json');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

