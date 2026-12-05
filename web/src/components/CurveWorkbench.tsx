import { useMemo, useState } from 'react';
import { buildAmmLvrComparison, buildLiquidityDecayCurve } from '../lib/quantEngine';

interface CurveWorkbenchProps {
  activeMarketName: string;
  activePrice: number;
  activeLEff: number;
  activeSecondsLeft: number;
  totalDurationSecs: number;
}

export function CurveWorkbench({
  activeMarketName,
  activePrice,
  activeLEff,
  activeSecondsLeft,
  totalDurationSecs,
}: CurveWorkbenchProps) {
  const actualProgressPct =
    totalDurationSecs > 0
      ? Math.min(95, Math.max(0, Math.round(((totalDurationSecs - activeSecondsLeft) / totalDurationSecs) * 100)))
      : 10;

  const [simElapsedPct, setSimElapsedPct] = useState<number>(actualProgressPct);

  const fracRemaining = Math.max(0.05, 1 - simElapsedPct / 100);
  const curvePts = useMemo(() => buildAmmLvrComparison(fracRemaining), [fracRemaining]);
  const decayPts = useMemo(() => buildLiquidityDecayCurve(), []);

  // SVG layout helpers (560 x 230)
  const W = 560;
  const H = 230;
  const padL = 46;
  const padR = 18;
  const padT = 18;
  const padB = 34;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const xPx = (p: number) => padL + p * plotW;
  const yNorm = (v: number, maxV: number) => padT + plotH * (1 - Math.min(maxV, Math.max(0, v)) / maxV);

  const pmValPath = curvePts
    .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${xPx(pt.price).toFixed(1)} ${yNorm(pt.pmAmmValueNorm, 1.05).toFixed(1)}`)
    .join(' ');
  const cpmmValPath = curvePts
    .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${xPx(pt.price).toFixed(1)} ${yNorm(pt.cpmmValueNorm, 1.05).toFixed(1)}`)
    .join(' ');

  const pmLvrPath = curvePts
    .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${xPx(pt.price).toFixed(1)} ${yNorm(pt.pmAmmLvrRate, 4.6).toFixed(1)}`)
    .join(' ');
  const cpmmLvrPath = curvePts
    .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${xPx(pt.price).toFixed(1)} ${yNorm(pt.cpmmLvrRate, 4.6).toFixed(1)}`)
    .join(' ');
  const lmsrLvrPath = curvePts
    .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${xPx(pt.price).toFixed(1)} ${yNorm(pt.lmsrLvrRate, 4.6).toFixed(1)}`)
    .join(' ');

  const lEffPath = decayPts
    .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${xPx(pt.progress / 100).toFixed(1)} ${yNorm(pt.lEffRatio, 1.05).toFixed(1)}`)
    .join(' ');
  const wealthPath = decayPts
    .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${xPx(pt.progress / 100).toFixed(1)} ${yNorm(pt.expectedWealthRatio, 1.05).toFixed(1)}`)
    .join(' ');

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <section className="panel">
        <div className="panel-header">
          <div>
            <h2>Why Paradigm Dynamic pm-AMM Fits Perpetual Strike Markets</h2>
            <div className="brand-sub">
              Live invariant model anchored to selected Solana Devnet market: <strong>{activeMarketName}</strong>
            </div>
          </div>
          <span className="pill pill-accent mono">
            Active P(YES) {(activePrice * 100).toFixed(1)}% | L_eff {(activeLEff / 1e6).toFixed(2)}
          </span>
        </div>
        <div className="panel-body">
          <div className="field-group" style={{ maxWidth: 540 }}>
            <label className="field-label" htmlFor="time-scrub">
              Simulated Market Elapsed Time (t / T): <span className="mono">{simElapsedPct}% elapsed</span>{' '}
              (L_eff / L_0 = <span className="mono">{Math.sqrt(fracRemaining).toFixed(3)}</span>)
            </label>
            <input
              id="time-scrub"
              type="range"
              min={0}
              max={95}
              step={5}
              value={simElapsedPct}
              onChange={(e) => setSimElapsedPct(Number(e.target.value))}
              style={{ width: '100%' }}
            />
          </div>

          <div className="two-col">
            <div className="panel" style={{ boxShadow: 'none' }}>
              <div className="panel-header">
                <h3>1. Pool Value V(P) = L_eff * phi(Phi^-1(P))</h3>
                <span className="brand-sub">Solid: pm-AMM | Dashed: Uniswap CPMM</span>
              </div>
              <div className="panel-body">
                <svg viewBox={`0 0 ${W} ${H}`} className="svg-chart" role="img" aria-label="Pool value vs YES probability">
                  {[0, 0.25, 0.5, 0.75, 1.0].map((tick) => (
                    <g key={tick}>
                      <line x1={padL} y1={yNorm(tick, 1.05)} x2={W - padR} y2={yNorm(tick, 1.05)} stroke="var(--border-subtle)" strokeDasharray="3 3" />
                      <text x={padL - 8} y={yNorm(tick, 1.05) + 4} textAnchor="end" fontSize="10" fill="var(--text-muted)">
                        {tick.toFixed(2)}
                      </text>
                    </g>
                  ))}
                  {[0.1, 0.3, 0.5, 0.7, 0.9].map((p) => (
                    <text key={p} x={xPx(p)} y={H - 10} textAnchor="middle" fontSize="10" fill="var(--text-muted)">
                      {Math.round(p * 100)}%
                    </text>
                  ))}
                  <line x1={xPx(activePrice)} y1={padT} x2={xPx(activePrice)} y2={H - padB} stroke="var(--yes-fg)" strokeWidth="1.5" strokeDasharray="4 3" />
                  <path d={cpmmValPath} fill="none" stroke="var(--text-muted)" strokeWidth="2" strokeDasharray="5 4" />
                  <path d={pmValPath} fill="none" stroke="var(--accent)" strokeWidth="3" />
                  <text x={xPx(activePrice)} y={padT - 5} textAnchor="middle" fontSize="10" fontWeight="700" fill="var(--yes-fg)">
                    Live {(activePrice * 100).toFixed(1)}%
                  </text>
                </svg>
                <p style={{ fontSize: 12, color: 'var(--text-secondary)', marginBottom: 0 }}>
                  Liquidity concentrates where binary outcome volatility peaks (near 50%) and withdraws smoothly toward 0% and 100%, where constant-product AMMs suffer heavy arbitrage bleed.
                </p>
              </div>
            </div>

            <div className="panel" style={{ boxShadow: 'none' }}>
              <div className="panel-header">
                <h3>2. Relative LVR / Pool Value Across Prices</h3>
                <span className="brand-sub">Blue: pm-AMM (Flat 1.0x) | Red: CPMM | Amber: LMSR</span>
              </div>
              <div className="panel-body">
                <svg viewBox={`0 0 ${W} ${H}`} className="svg-chart" role="img" aria-label="LVR comparison across AMM designs">
                  {[1, 2, 3, 4].map((tick) => (
                    <g key={tick}>
                      <line x1={padL} y1={yNorm(tick, 4.6)} x2={W - padR} y2={yNorm(tick, 4.6)} stroke="var(--border-subtle)" strokeDasharray="3 3" />
                      <text x={padL - 8} y={yNorm(tick, 4.6) + 4} textAnchor="end" fontSize="10" fill="var(--text-muted)">
                        {tick}x
                      </text>
                    </g>
                  ))}
                  {[0.1, 0.3, 0.5, 0.7, 0.9].map((p) => (
                    <text key={p} x={xPx(p)} y={H - 10} textAnchor="middle" fontSize="10" fill="var(--text-muted)">
                      {Math.round(p * 100)}%
                    </text>
                  ))}
                  <path d={cpmmLvrPath} fill="none" stroke="var(--no-fg)" strokeWidth="2.2" />
                  <path d={lmsrLvrPath} fill="none" stroke="var(--warn-fg)" strokeWidth="2.2" strokeDasharray="5 3" />
                  <path d={pmLvrPath} fill="none" stroke="var(--accent)" strokeWidth="3" />
                </svg>
                <p style={{ fontSize: 12, color: 'var(--text-secondary)', marginBottom: 0 }}>
                  Under Gaussian crypto price-minus-strike dynamics, pm-AMM keeps LP loss-versus-rebalancing uniform across every probability while CPMM and LMSR spike sharply as expiry approaches.
                </p>
              </div>
            </div>
          </div>

          <div className="two-col" style={{ marginTop: 16 }}>
            <div className="panel" style={{ boxShadow: 'none' }}>
              <div className="panel-header">
                <h3>3. Dynamic Liquidity Schedule L(t) = L_0 * sqrt(1 - t/T)</h3>
                <span className="brand-sub">Blue: L_eff / L_0 | Green Dashed: Expected Remaining Value</span>
              </div>
              <div className="panel-body">
                <svg viewBox={`0 0 ${W} ${H}`} className="svg-chart" role="img" aria-label="Dynamic liquidity withdrawal schedule">
                  {[0, 0.25, 0.5, 0.75, 1.0].map((tick) => (
                    <g key={tick}>
                      <line x1={padL} y1={yNorm(tick, 1.05)} x2={W - padR} y2={yNorm(tick, 1.05)} stroke="var(--border-subtle)" strokeDasharray="3 3" />
                      <text x={padL - 8} y={yNorm(tick, 1.05) + 4} textAnchor="end" fontSize="10" fill="var(--text-muted)">
                        {Math.round(tick * 100)}%
                      </text>
                    </g>
                  ))}
                  {[0, 25, 50, 75, 100].map((pct) => (
                    <text key={pct} x={xPx(pct / 100)} y={H - 10} textAnchor="middle" fontSize="10" fill="var(--text-muted)">
                      {pct}% T
                    </text>
                  ))}
                  <line x1={xPx(simElapsedPct / 100)} y1={padT} x2={xPx(simElapsedPct / 100)} y2={H - padB} stroke="var(--warn-fg)" strokeWidth="1.5" strokeDasharray="4 3" />
                  <path d={wealthPath} fill="none" stroke="var(--yes-fg)" strokeWidth="2.2" strokeDasharray="5 4" />
                  <path d={lEffPath} fill="none" stroke="var(--accent)" strokeWidth="3" />
                </svg>
              </div>
            </div>

            <div className="panel" style={{ boxShadow: 'none' }}>
              <div className="panel-header">
                <h3>Why Not Order Books, CPMM, or Parimutuel?</h3>
              </div>
              <div className="panel-body" style={{ fontSize: 13 }}>
                <div className="table-scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>Mechanism</th>
                        <th>Strike Market Weakness</th>
                        <th>Dynamic pm-AMM Advantage</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr>
                        <td><strong>Order Book</strong></td>
                        <td>Cold-start liquidity gap on long-tail weekly strikes</td>
                        <td>Instant single-deposit liquidity from t=0 at any seed price</td>
                      </tr>
                      <tr>
                        <td><strong>Uniswap CPMM</strong></td>
                        <td>LPs lose ~100% at binary expiry; severe extreme-price LVR</td>
                        <td>Continuous √(T-t) liquidity release preserves ~50% LP wealth</td>
                      </tr>
                      <tr>
                        <td><strong>Hanson LMSR</strong></td>
                        <td>Fixed subsidy loss independent of time-to-expiry</td>
                        <td>Time-varying L_eff matches option gamma near expiry</td>
                      </tr>
                      <tr>
                        <td><strong>Parimutuel</strong></td>
                        <td>Final odds unknown until lock; no live secondary exit</td>
                        <td>Deterministic 2% swap exit anytime + free YES/NO swaps</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}

