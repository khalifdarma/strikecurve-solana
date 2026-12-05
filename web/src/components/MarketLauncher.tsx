import { useState } from 'react';
import type { PmAmmClient } from '@pm-amm/sdk';
import { digitalProbAbove } from '../lib/quantEngine';
import type { PerpFeedMap } from '../lib/perpFeeds';

interface MarketLauncherProps {
  perps: PerpFeedMap | null;
  client: PmAmmClient | null;
  walletSol: number;
  walletReady: boolean;
  onCreated: (marketPda: string, marketId: number, name: string, asset: 'SOL' | 'BTC' | 'ETH', strike: number, sig: string) => void;
}

export function MarketLauncher({ perps, client, walletSol, walletReady, onCreated }: MarketLauncherProps) {
  const [asset, setAsset] = useState<'SOL' | 'BTC' | 'ETH'>('SOL');
  const [strike, setStrike] = useState('65');
  const [days, setDays] = useState('7');
  const [depositUsdc, setDepositUsdc] = useState('50');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const feed = perps?.[asset] ?? null;
  const strikeNum = Number(strike) || (feed?.markPx ?? 60);
  const daysNum = Math.max(1, Math.min(30, Number(days) || 7));
  const depositNum = Math.max(10, Math.min(500, Number(depositUsdc) || 50));

  const fairProb = feed
    ? digitalProbAbove(feed.markPx, strikeNum, feed.estAnnualVol, daysNum, feed.fundingApr)
    : 0.5;
  const seedBps = Math.max(100, Math.min(9900, Math.round(fairProb * 10000)));
  const marketName = `${asset} above $${strikeNum.toLocaleString('en-US')} in ${daysNum}d?`;

  function handleAssetSwitch(next: 'SOL' | 'BTC' | 'ETH') {
    setAsset(next);
    const f = perps?.[next];
    if (f) {
      const roundStep = next === 'BTC' ? 1000 : next === 'ETH' ? 50 : 2;
      setStrike(String(Math.round((f.markPx * 1.08) / roundStep) * roundStep));
    }
  }

  async function handleLaunch() {
    if (!client || !walletReady) return;
    setBusy(true);
    setErr(null);
    setMsg('Broadcasting createMarket on Solana Devnet...');
    try {
      const res = await client.send.createMarket({
        name: marketName.slice(0, 64),
        durationSecs: Math.round(daysNum * 86400),
        initialPriceBps: seedBps,
        depositUsdc: depositNum,
      });
      setMsg(`Launched live pm-AMM Market #${res.marketId} on Solana Devnet!`);
      onCreated(String(res.marketPda), res.marketId, marketName, asset, strikeNum, res.signature);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel">
      <div className="panel-header">
        <div>
          <h2>Launch Perp-Anchored Strike Market on Solana Devnet</h2>
          <div className="brand-sub">
            Auto-computes Black-Scholes digital seed probability Phi(d2) from live perpetuals mark price, funding drift, and volatility.
          </div>
        </div>
        <span className="pill pill-accent mono">Seed: {(seedBps / 100).toFixed(2)}% YES</span>
      </div>
      <div className="panel-body">
        <div className="two-col">
          <div>
            <div style={{ display: 'flex', gap: 8, marginBottom: 14 }}>
              {(['SOL', 'BTC', 'ETH'] as const).map((sym) => (
                <button
                  key={sym}
                  type="button"
                  className={`btn btn-sm ${asset === sym ? 'btn-primary' : ''}`}
                  onClick={() => handleAssetSwitch(sym)}
                >
                  {sym}-PERP
                </button>
              ))}
            </div>

            <div className="field-group">
              <label className="field-label" htmlFor="launch-strike">
                Strike Price (USD) {feed ? `(Live Mark: $${feed.markPx.toLocaleString('en-US', { maximumFractionDigits: 2 })})` : ''}
              </label>
              <input
                id="launch-strike"
                className="field-input mono"
                value={strike}
                onChange={(e) => setStrike(e.target.value.replace(/[^0-9.]/g, ''))}
              />
            </div>

            <div className="two-col">
              <div className="field-group">
                <label className="field-label" htmlFor="launch-days">Expiry Window (1 to 30 days)</label>
                <input
                  id="launch-days"
                  className="field-input mono"
                  type="number"
                  min={1}
                  max={30}
                  value={days}
                  onChange={(e) => setDays(e.target.value)}
                />
              </div>
              <div className="field-group">
                <label className="field-label" htmlFor="launch-usdc">Seed Liquidity (mUSDC)</label>
                <input
                  id="launch-usdc"
                  className="field-input mono"
                  type="number"
                  min={10}
                  max={500}
                  value={depositUsdc}
                  onChange={(e) => setDepositUsdc(e.target.value)}
                />
              </div>
            </div>

            {walletSol < 0.045 && (
              <div className="callout callout-warn">
                Creating a new on-chain market requires ~0.045 Devnet SOL rent (your browser burner has{' '}
                <span className="mono">{walletSol.toFixed(4)} SOL</span>). Trading and LPing on existing markets works immediately with 0.02 SOL!
              </div>
            )}

            {msg && <div className="callout callout-ok">{msg}</div>}
            {err && <div className="callout callout-err">{err}</div>}

            <button
              type="button"
              className="btn btn-primary"
              disabled={!walletReady || busy || walletSol < 0.045}
              onClick={handleLaunch}
            >
              {busy ? 'Creating Market on Devnet...' : `Deploy "${marketName}" Live`}
            </button>
          </div>

          <div>
            <div className="meta-grid" style={{ gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' }}>
              <div className="meta-box">
                <div className="meta-label">Market Title</div>
                <div className="meta-val" style={{ fontSize: 13 }}>{marketName}</div>
              </div>
              <div className="meta-box">
                <div className="meta-label">Black-Scholes Seed</div>
                <div className="meta-val mono">{seedBps} bps ({(seedBps / 100).toFixed(2)}%)</div>
              </div>
              <div className="meta-box">
                <div className="meta-label">Perp Funding APR</div>
                <div className="meta-val mono">{feed ? `${(feed.fundingApr * 100).toFixed(2)}%` : '-'}</div>
              </div>
              <div className="meta-box">
                <div className="meta-label">Est. Realized Vol</div>
                <div className="meta-val mono">{feed ? `${(feed.estAnnualVol * 100).toFixed(1)}%` : '-'}</div>
              </div>
            </div>

            <div className="callout callout-info" style={{ fontSize: 12 }}>
              <strong>Zero-Liquidation Payoff vs Perps:</strong> A leveraged long perp on {asset} risks full margin liquidation on intraday wicks. Buying YES at{' '}
              <span className="mono">${(seedBps / 10000).toFixed(2)}</span> caps downside to exact premium paid while paying{' '}
              <span className="mono">$1.00 mUSDC</span> ({(10000 / seedBps).toFixed(2)}x) if {asset} closes above{' '}
              <span className="mono">${strikeNum.toLocaleString('en-US')}</span> at expiry.
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

