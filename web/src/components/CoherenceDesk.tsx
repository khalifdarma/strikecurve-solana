import { useState } from 'react';
import { PublicKey } from '@solana/web3.js';
import type { MarketAccount, PmAmmClient } from '@pm-amm/sdk';
import { marketState, minOutput, quoteSwap } from '../lib/pm-amm-helpers';
import { analyzeCoherence, bandProbabilities } from '../lib/quantEngine';
import type { PerpAssetFeed } from '../lib/perpFeeds';

export interface LiveGroupLeg {
  index: number;
  label: string;
  pda: string;
  marketId: number;
  account: MarketAccount;
}

interface CoherenceDeskProps {
  groupName: string;
  groupPda: string;
  lowStrike: number;
  highStrike: number;
  solPerp: PerpAssetFeed | null;
  legs: LiveGroupLeg[];
  client: PmAmmClient | null;
  walletReady: boolean;
  onTxComplete: (label: string, sig: string) => void;
}

export function CoherenceDesk({
  groupName,
  groupPda,
  lowStrike,
  highStrike,
  solPerp,
  legs,
  client,
  walletReady,
  onTxComplete,
}: CoherenceDeskProps) {
  const [tradeUsdc, setTradeUsdc] = useState('10');
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  const states = legs.map((leg) => marketState(leg.account));
  const avgDaysLeft =
    states.length > 0 ? Math.max(0.05, states[0].secondsLeft / 86400) : 14;

  const fairBands = solPerp
    ? bandProbabilities(
        solPerp.markPx,
        lowStrike,
        highStrike,
        solPerp.estAnnualVol,
        avgDaysLeft,
        solPerp.fundingApr
      )
    : [0.333, 0.334, 0.333];

  const analysis = analyzeCoherence(
    legs.map((leg, i) => ({
      index: leg.index,
      label: leg.label,
      pda: leg.pda,
      ammPrice: states[i]?.price ?? 0.33,
      fairPrice: fairBands[i],
    }))
  );

  const amountRaw = Math.max(1_000_000, Math.round((Number(tradeUsdc) || 5) * 1_000_000));

  async function executeLegTrade(leg: LiveGroupLeg, dir: 'usdcToYes' | 'usdcToNo', key: string) {
    if (!client || !walletReady) return;
    setBusyKey(key);
    setErrMsg(null);
    setStatusMsg(`Quoting & executing ${dir === 'usdcToYes' ? 'Buy YES' : 'Buy NO'} on ${leg.label}...`);
    try {
      const fresh = await client.fetchMarket(new PublicKey(leg.pda));
      if (!fresh) throw new Error('Unable to fetch fresh market account from Devnet.');
      const q = quoteSwap(fresh, dir, amountRaw);
      const minOut = minOutput(q, 200); // 2% slippage buffer for Devnet latency
      const sig = await client.send.swap(new PublicKey(leg.pda), dir, amountRaw, minOut);
      setStatusMsg(
        `Confirmed on Solana Devnet: ${dir === 'usdcToYes' ? 'Bought YES' : 'Bought NO'} (${(q.out / 1e6).toFixed(2)} est. shares) on ${leg.label}.`
      );
      onTxComplete(`${dir === 'usdcToYes' ? 'Buy YES' : 'Buy NO'} ${leg.label}`, sig);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyKey(null);
    }
  }

  async function executeBasketRebalance() {
    if (!client || !walletReady || analysis.recommendedDirection === 'NONE') return;
    const dir = analysis.recommendedDirection;
    setBusyKey('basket');
    setErrMsg(null);
    const sigs: string[] = [];
    try {
      for (let i = 0; i < legs.length; i++) {
        const leg = legs[i];
        setStatusMsg(`Coherence Basket (${i + 1}/${legs.length}): ${dir === 'usdcToNo' ? 'Buy NO' : 'Buy YES'} on ${leg.label}...`);
        const fresh = await client.fetchMarket(new PublicKey(leg.pda));
        if (!fresh) continue;
        const q = quoteSwap(fresh, dir, amountRaw);
        const sig = await client.send.swap(new PublicKey(leg.pda), dir, amountRaw, minOutput(q, 250));
        sigs.push(sig);
        onTxComplete(`Coherence ${dir === 'usdcToNo' ? 'NO' : 'YES'} (${leg.label})`, sig);
      }
      setStatusMsg(`Executed ${sigs.length}-leg Coherence Basket on Solana Devnet! Refreshing live sum(P_i)...`);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyKey(null);
    }
  }

  const sumPct = (analysis.sumProb * 100).toFixed(2);
  const driftSign = analysis.driftBps > 0 ? '+' : '';

  return (
    <section className="panel">
      <div className="panel-header">
        <div>
          <h2>Multi-Outcome Coherence Keeper: {groupName}</h2>
          <div className="brand-sub">
            Solves Predict §5 &amp; §7 multi-outcome probability drift across independent binary pm-AMM legs on Solana Devnet.
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <span
            className={`pill mono ${
              analysis.status === 'COHERENT'
                ? 'pill-live'
                : analysis.status === 'OVERPRICED_YES'
                  ? 'pill-warn'
                  : 'pill-accent'
            }`}
          >
            Sum P_i = {sumPct}% ({driftSign}{analysis.driftBps} bps)
          </span>
          <a
            className="btn btn-sm mono"
            href={`https://solscan.io/account/${groupPda}?cluster=devnet`}
            target="_blank"
            rel="noreferrer"
          >
            Group PDA
          </a>
        </div>
      </div>

      <div className="panel-body">
        <div className="meta-grid">
          <div className="meta-box">
            <div className="meta-label">Coherence Status</div>
            <div className="meta-val">
              {analysis.status === 'COHERENT'
                ? 'Coherent (~100%)'
                : analysis.status === 'OVERPRICED_YES'
                  ? 'Overpriced YES (>100%)'
                  : 'Underpriced YES (<100%)'}
            </div>
            <div className="brand-sub">
              {analysis.recommendedDirection === 'usdcToNo'
                ? 'Arb direction: Buy NO across legs'
                : analysis.recommendedDirection === 'usdcToYes'
                  ? 'Arb direction: Buy YES across legs'
                  : 'Inside equilibrium band'}
            </div>
          </div>

          <div className="meta-box">
            <div className="meta-label">Basket Cost / $1 Payout</div>
            <div className="meta-val mono">${analysis.basketCostPerDollarPayout.toFixed(4)}</div>
            <div className="brand-sub mono">
              Gross edge: {analysis.grossEdgeBps} bps | Net (after 2% fee): {analysis.netEdgeBpsAfter2PctFee} bps
            </div>
          </div>

          <div className="meta-box">
            <div className="meta-label">Top Single-Leg Perp Edge</div>
            <div className="meta-val">
              {analysis.topRebalanceLeg
                ? `${analysis.topRebalanceLeg.direction === 'usdcToYes' ? 'Buy YES' : 'Buy NO'} (${analysis.topRebalanceLeg.edgeBps} bps)`
                : 'Balanced'}
            </div>
            <div className="brand-sub">{analysis.topRebalanceLeg?.label ?? '-'}</div>
          </div>
        </div>

        {statusMsg && <div className="callout callout-ok">{statusMsg}</div>}
        {errMsg && <div className="callout callout-err">{errMsg}</div>}

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', marginBottom: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <label htmlFor="coh-usdc" className="field-label" style={{ margin: 0 }}>
              Size per leg (mUSDC):
            </label>
            <input
              id="coh-usdc"
              className="field-input mono"
              style={{ width: 96, minHeight: 34 }}
              value={tradeUsdc}
              onChange={(e) => setTradeUsdc(e.target.value.replace(/[^0-9.]/g, ''))}
            />
          </div>

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {analysis.topRebalanceLeg && (
              <button
                type="button"
                className="btn btn-primary"
                disabled={!walletReady || busyKey !== null}
                onClick={() => {
                  const leg = legs[analysis.topRebalanceLeg!.index];
                  executeLegTrade(leg, analysis.topRebalanceLeg!.direction, `top-${leg.index}`);
                }}
              >
                {busyKey?.startsWith('top-')
                  ? 'Executing on Devnet...'
                  : `1-Tap Rebalance Top Edge (${analysis.topRebalanceLeg.direction === 'usdcToYes' ? 'YES' : 'NO'})`}
              </button>
            )}
            <button
              type="button"
              className="btn"
              disabled={!walletReady || busyKey !== null || analysis.recommendedDirection === 'NONE'}
              onClick={executeBasketRebalance}
            >
              {busyKey === 'basket'
                ? 'Running 3-Leg Basket...'
                : analysis.recommendedDirection === 'usdcToNo'
                  ? 'Execute Full NO Coherence Basket (3 txs)'
                  : analysis.recommendedDirection === 'usdcToYes'
                    ? 'Execute Full YES Coherence Basket (3 txs)'
                    : 'Basket Coherent'}
            </button>
          </div>
        </div>

        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Band Leg</th>
                <th>Live pm-AMM YES</th>
                <th>Perp Fair P(Band)</th>
                <th>Mispricing Edge</th>
                <th>Dynamic L_eff</th>
                <th>Live On-Chain Actions ({tradeUsdc || '10'} mUSDC)</th>
              </tr>
            </thead>
            <tbody>
              {legs.map((leg, i) => {
                const st = states[i];
                const fair = fairBands[i] ?? 0.33;
                const edgeBps = Math.round((fair - st.price) * 10000);
                return (
                  <tr key={leg.pda}>
                    <td>
                      <div style={{ fontWeight: 600 }}>{leg.label}</div>
                      <a
                        className="mono"
                        style={{ fontSize: 11, color: 'var(--text-muted)' }}
                        href={`https://pm-amm-devnet.vercel.app/market/${leg.marketId}`}
                        target="_blank"
                        rel="noreferrer"
                      >
                        Market #{leg.marketId}
                      </a>
                    </td>
                    <td className="mono" style={{ fontWeight: 700 }}>{(st.price * 100).toFixed(2)}%</td>
                    <td className="mono">{(fair * 100).toFixed(2)}%</td>
                    <td>
                      <span className={`pill mono ${edgeBps > 150 ? 'pill-live' : edgeBps < -150 ? 'pill-no' : ''}`}>
                        {edgeBps >= 0 ? `+${edgeBps}` : edgeBps} bps
                      </span>
                    </td>
                    <td className="mono">{(st.lEff / 1e6).toFixed(2)}</td>
                    <td>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        <button
                          type="button"
                          className="btn btn-sm btn-yes"
                          disabled={!walletReady || busyKey !== null}
                          onClick={() => executeLegTrade(leg, 'usdcToYes', `y-${i}`)}
                        >
                          {busyKey === `y-${i}` ? 'Sending...' : 'Buy YES'}
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm btn-no"
                          disabled={!walletReady || busyKey !== null}
                          onClick={() => executeLegTrade(leg, 'usdcToNo', `n-${i}`)}
                        >
                          {busyKey === `n-${i}` ? 'Sending...' : 'Buy NO'}
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}

