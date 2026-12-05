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
const WALLET_PATH = path.resolve(__dirname, '..', 'devnet-wallet.json');
const DEPLOY_OUT = path.resolve(__dirname, '..', 'deployment.json');

const EXISTING = {
  groupId: 209524245098910,
  groupPda: 'GYHUREXPUe4qc1wsXQxsHQrhrUv2fw4bDMjxXEKkDrH3',
  lowStrike: 52,
  highStrike: 62,
  legs: [
    { label: 'SOL below $52', pda: 'HejiTDoo8Y3oJ6X62DByrYD8QfbFLjYKwiqLGcq9vKQz', marketId: 8958937708395, kind: 'below', strikeLow: 52 },
    { label: 'SOL $52 to $62', pda: 'BgNcWuPqfs7ntUe5971kP194zf2dmTybscor6AYLENa8', marketId: 13911778014769, kind: 'band', strikeLow: 52, strikeHigh: 62 },
    { label: 'SOL above $62', pda: 'GuEdeJUWiGEXyhgU4aGhuHFNfxmpxHSaxbgxiKViS4pk', marketId: 16609508540416, kind: 'above', strikeHigh: 62 },
  ],
  solMarket: {
    name: 'SOL above $60 by Dec 19?',
    asset: 'SOL',
    strike: 60,
    marketId: 11777695037374,
    marketPda: 'GVH8DbLkfGq2Nf3mxnEMu7t58cJMSkrrHKmisWS8pWAf',
    initialPriceBps: 3768,
    signature: '27iWuaktbHFzLcw18YSRUk9NCojMZ66LtH3aayWmKDxYu6pnzgXADmmwJTSDaWNT5tpZ9NWZa5xLB5nkHGuGCQSz',
  },
};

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
  const lEff = lZero * Math.sqrt(Math.max(endTs - now, 1));
  const lLast = lZero * Math.sqrt(Math.max(endTs - m.lastAccrualTs.toNumber(), 1));
  const scale = lLast > 0 ? lEff / lLast : 0;
  const x = i80f48ToNumber(m.reserveYes) * scale;
  const y = i80f48ToNumber(m.reserveNo) * scale;
  const price = lEff > 0 ? capitalPhi((y - x) / lEff) : 0.5;
  return { x, y, lEff, price };
}

function quoteSwapExact(m, dir, amountIn) {
  const { x, y, lEff: L, price } = getMarketState(m);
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
  return { out, minOut: Math.floor((out * 9750) / 10000), price };
}

function digitalProbAbove(spot, strike, annualVol, days, driftAnnual) {
  const tau = days / 365;
  const d2 = (Math.log(spot / strike) + (driftAnnual - 0.5 * annualVol * annualVol) * tau) / (annualVol * Math.sqrt(tau));
  return Math.max(0.05, Math.min(0.95, capitalPhi(d2)));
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

async function main() {
  const arr = JSON.parse(fs.readFileSync(WALLET_PATH, 'utf8'));
  const kp = Keypair.fromSecretKey(Uint8Array.from(arr));
  const connection = new Connection(RPC, 'confirmed');
  const provider = new AnchorProvider(connection, new Wallet(kp), { commitment: 'confirmed' });
  const client = PmAmmClient.fromProvider(provider, PROGRAM_ID, USDC_MINT);

  const solBal = (await connection.getBalance(kp.publicKey)) / LAMPORTS_PER_SOL;
  const ata = getAssociatedTokenAddressSync(USDC_MINT, kp.publicKey);
  const usdcBal = Number((await connection.getTokenAccountBalance(ata)).value.uiAmount ?? 0);
  console.log('[BUILDER BAL]', { pubkey: kp.publicKey.toBase58(), sol: solBal, usdc: usdcBal });

  const perps = await fetchPerpTelemetry();
  const durationDays = 14;
  const durationSecs = durationDays * 86400;

  const btcStrike = Math.round((perps.BTC.markPx * 1.08) / 1000) * 1000;
  const ethStrike = Math.round((perps.ETH.markPx * 1.07) / 50) * 50;
  const btcBps = Math.round(digitalProbAbove(perps.BTC.markPx, btcStrike, perps.BTC.estAnnualVol, durationDays, perps.BTC.fundingApr) * 10000);
  const ethBps = Math.round(digitalProbAbove(perps.ETH.markPx, ethStrike, perps.ETH.estAnnualVol, durationDays, perps.ETH.fundingApr) * 10000);

  const txLog = [
    {
      label: `Create Binary Market: ${EXISTING.solMarket.name}`,
      signature: EXISTING.solMarket.signature,
      marketPda: EXISTING.solMarket.marketPda,
      marketId: EXISTING.solMarket.marketId,
    },
  ];

  // Create BTC & ETH Binary Perp-Strike Markets (140 mUSDC each)
  console.log(`\n[DEPLOY BTC] BTC above $${btcStrike.toLocaleString('en-US')} by Dec 19? (seed=${btcBps} bps)...`);
  const mBtc = await client.send.createMarket({
    name: `BTC above $${btcStrike.toLocaleString('en-US')} by Dec 19?`,
    durationSecs,
    initialPriceBps: btcBps,
    depositUsdc: 140,
  });
  console.log('[BTC OK]', mBtc);
  txLog.push({ label: `Create Binary Market: BTC above $${btcStrike.toLocaleString('en-US')} by Dec 19?`, signature: mBtc.signature, marketPda: String(mBtc.marketPda), marketId: mBtc.marketId });

  console.log(`\n[DEPLOY ETH] ETH above $${ethStrike.toLocaleString('en-US')} by Dec 19? (seed=${ethBps} bps)...`);
  const mEth = await client.send.createMarket({
    name: `ETH above $${ethStrike.toLocaleString('en-US')} by Dec 19?`,
    durationSecs,
    initialPriceBps: ethBps,
    depositUsdc: 120,
  });
  console.log('[ETH OK]', mEth);
  txLog.push({ label: `Create Binary Market: ETH above $${ethStrike.toLocaleString('en-US')} by Dec 19?`, signature: mEth.signature, marketPda: String(mEth.marketPda), marketId: mEth.marketId });

  // Execute REAL LIVE TRADES + LP DEPOSITS on Solana Devnet!
  // 1) Buy YES 35 mUSDC on Multi-Outcome Leg 1 ($52-$62)
  const leg1Pk = new PublicKey(EXISTING.legs[1].pda);
  const q1 = quoteSwapExact(await client.fetchMarket(leg1Pk), 'usdcToYes', 35_000_000);
  const sig1 = await client.send.swap(leg1Pk, 'usdcToYes', 35_000_000, q1.minOut);
  console.log('[SWAP LEG 1]', sig1);
  txLog.push({ label: 'Buy YES 35 mUSDC on SOL $52-$62 band leg', signature: sig1, marketPda: EXISTING.legs[1].pda });

  // 2) Buy YES 30 mUSDC on Multi-Outcome Leg 2 (> $62) -> creates live sum(P_i) > 100% coherence opportunity!
  const leg2Pk = new PublicKey(EXISTING.legs[2].pda);
  const q2 = quoteSwapExact(await client.fetchMarket(leg2Pk), 'usdcToYes', 30_000_000);
  const sig2 = await client.send.swap(leg2Pk, 'usdcToYes', 30_000_000, q2.minOut);
  console.log('[SWAP LEG 2]', sig2);
  txLog.push({ label: 'Buy YES 30 mUSDC on SOL > $62 band leg', signature: sig2, marketPda: EXISTING.legs[2].pda });

  // 3) Buy YES 20 mUSDC + Add LP 30 mUSDC on Binary SOL > $60
  const solPk = new PublicKey(EXISTING.solMarket.marketPda);
  const qSol = quoteSwapExact(await client.fetchMarket(solPk), 'usdcToYes', 20_000_000);
  const sigSolSwap = await client.send.swap(solPk, 'usdcToYes', 20_000_000, qSol.minOut);
  console.log('[SWAP SOL]', sigSolSwap);
  txLog.push({ label: 'Buy YES 20 mUSDC on SOL above $60', signature: sigSolSwap, marketPda: EXISTING.solMarket.marketPda });

  const sigSolLp = await client.send.depositLiquidity(solPk, 30);
  console.log('[LP SOL]', sigSolLp);
  txLog.push({ label: 'Deposit 30 mUSDC LP on SOL above $60', signature: sigSolLp, marketPda: EXISTING.solMarket.marketPda });

  // 4) Buy NO 15 mUSDC on Binary BTC & Buy YES 15 mUSDC on Binary ETH
  const btcPk = new PublicKey(String(mBtc.marketPda));
  const qBtc = quoteSwapExact(await client.fetchMarket(btcPk), 'usdcToNo', 15_000_000);
  const sigBtcSwap = await client.send.swap(btcPk, 'usdcToNo', 15_000_000, qBtc.minOut);
  console.log('[SWAP BTC]', sigBtcSwap);
  txLog.push({ label: `Buy NO 15 mUSDC on BTC above $${btcStrike.toLocaleString('en-US')}`, signature: sigBtcSwap, marketPda: String(mBtc.marketPda) });

  const ethPk = new PublicKey(String(mEth.marketPda));
  const qEth = quoteSwapExact(await client.fetchMarket(ethPk), 'usdcToYes', 15_000_000);
  const sigEthSwap = await client.send.swap(ethPk, 'usdcToYes', 15_000_000, qEth.minOut);
  console.log('[SWAP ETH]', sigEthSwap);
  txLog.push({ label: `Buy YES 15 mUSDC on ETH above $${ethStrike.toLocaleString('en-US')}`, signature: sigEthSwap, marketPda: String(mEth.marketPda) });

  // 5) Check live Multi-Outcome Coherence Sum!
  const finalLegs = await Promise.all(EXISTING.legs.map((l) => client.fetchMarket(new PublicKey(l.pda))));
  const legPrices = finalLegs.map((m, i) => ({ label: EXISTING.legs[i].label, price: Number(getMarketState(m).price.toFixed(4)) }));
  const sumProb = legPrices.reduce((a, b) => a + b.price, 0);
  console.log('\n=== LIVE MULTI-OUTCOME COHERENCE ===');
  console.log({ sumProb: Number(sumProb.toFixed(4)), driftBps: Math.round((sumProb - 1) * 10000), legPrices });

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
      name: 'SOL Price Band Dec 19',
      asset: 'SOL',
      lowStrike: EXISTING.lowStrike,
      highStrike: EXISTING.highStrike,
      groupId: EXISTING.groupId,
      groupPda: EXISTING.groupPda,
      legs: EXISTING.legs,
    },
    binaryMarkets: [
      {
        name: EXISTING.solMarket.name,
        asset: 'SOL',
        strike: EXISTING.solMarket.strike,
        marketId: EXISTING.solMarket.marketId,
        marketPda: EXISTING.solMarket.marketPda,
        initialPriceBps: EXISTING.solMarket.initialPriceBps,
      },
      {
        name: `BTC above $${btcStrike.toLocaleString('en-US')} by Dec 19?`,
        asset: 'BTC',
        strike: btcStrike,
        marketId: mBtc.marketId,
        marketPda: String(mBtc.marketPda),
        initialPriceBps: btcBps,
      },
      {
        name: `ETH above $${ethStrike.toLocaleString('en-US')} by Dec 19?`,
        asset: 'ETH',
        strike: ethStrike,
        marketId: mEth.marketId,
        marketPda: String(mEth.marketPda),
        initialPriceBps: ethBps,
      },
    ],
    seedTransactions: txLog,
  };

  fs.writeFileSync(DEPLOY_OUT, JSON.stringify(manifest, null, 2) + '\n', 'utf8');
  console.log('[SAVED] deployment.json with', txLog.length, 'live Devnet txs!');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

