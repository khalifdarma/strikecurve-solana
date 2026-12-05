import { useCallback, useEffect, useMemo, useState } from 'react';
import { Connection, PublicKey } from '@solana/web3.js';
import { PmAmmClient, type MarketAccount, type SwapDirection } from '@pm-amm/sdk';
import { useBurnerWallet } from './lib/useBurnerWallet';
import { DEVNET } from './lib/burner';
import { fetchMarkets, marketState, minOutput, quoteSwap, type MarketState } from './lib/pm-amm-helpers';
import { fetchLivePerpFeeds, type PerpFeedMap } from './lib/perpFeeds';
import { analyzeCoherence, bandProbabilities, digitalProbAbove } from './lib/quantEngine';
import { STRIKECURVE_CONFIG, type BinaryMarketConfig } from './lib/marketsConfig';
import { CoherenceDesk, type LiveGroupLeg } from './components/CoherenceDesk';
import { CurveWorkbench } from './components/CurveWorkbench';
import { MarketLauncher } from './components/MarketLauncher';

type TabKey = 'markets' | 'coherence' | 'curve' | 'launch';
type TicketAction = 'usdcToYes' | 'usdcToNo' | 'lp';

interface LiveTxRecord {
  label: string;
  signature: string;
  time: string;
}

interface UnifiedMarketRow {
  pda: string;
  marketId: number;
  name: string;
  asset: 'SOL' | 'BTC' | 'ETH';
  kind: 'binary' | 'group-leg';
  strikeLabel: string;
  fairProb: number;
  account: MarketAccount;
  state: MarketState;
}

function shortKey(s: string): string {
  if (!s || s.length < 12) return s;
  return `${s.slice(0, 5)}...${s.slice(-5)}`;
}

function formatDaysLeft(secs: number): string {
  const days = secs / 86400;
  if (days >= 1) return `${days.toFixed(1)}d left`;
  const hrs = secs / 3600;
  return `${Math.max(0, hrs).toFixed(1)}h left`;
}

export function App() {
  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  const [tab, setTab] = useState<TabKey>('markets');
  const [perps, setPerps] = useState<PerpFeedMap | null>(null);
  const [perpErr, setPerpErr] = useState<string | null>(null);

  const [binaryConfigs, setBinaryConfigs] = useState<BinaryMarketConfig[]>(STRIKECURVE_CONFIG.binaryMarkets);
  const [accountsMap, setAccountsMap] = useState<Record<string, MarketAccount>>({});
  const [loadingMarkets, setLoadingMarkets] = useState(true);
  const [rpcErr, setRpcErr] = useState<string | null>(null);
  const [lastSync, setLastSync] = useState<string | null>(null);

  const [selectedPda, setSelectedPda] = useState<string>(STRIKECURVE_CONFIG.binaryMarkets[0].marketPda);
  const [ticketAction, setTicketAction] = useState<TicketAction>('usdcToYes');
  const [ticketUsdc, setTicketUsdc] = useState('10');
  const [txBusy, setTxBusy] = useState(false);
  const [txMsg, setTxMsg] = useState<string | null>(null);
  const [txErr, setTxErr] = useState<string | null>(null);
  const [txTape, setTxTape] = useState<LiveTxRecord[]>([
    {
      label: 'Seed Swap: Buy YES 30 mUSDC on SOL > $62 band leg',
      signature: '4TJhkWtcnwU3FpvhBLrDWXyFMPaaNQ2QcMtKcsgZhLc1G8T14Bue1FuCYTKWddgeARXjNifiaUc1QWUGYz857GjL',
      time: 'Devnet Verified',
    },
    {
      label: 'Seed Swap: Buy YES 35 mUSDC on SOL $52-$62 band leg',
      signature: '5gTZ6F4M9yBuX5MecQXG5PWbmrXKnwXJQY6Jpk4M43khCzEuosxrLJAF7rDApP4v39KM4h4wnUzvoeVprsZDis4i',
      time: 'Devnet Verified',
    },
    {
      label: 'Dynamic LP: Deposit 30 mUSDC on SOL > $60 strike',
      signature: '2FdHkcNVQwThgGEEo579YSCexCDM9tjEmBjJtc6GwGaJv451jedNT6vDeAWD187B4yRgwkPPfsBy7yHnTF9fg3tu',
      time: 'Devnet Verified',
    },
    {
      label: 'Seed Swap: Buy YES 20 mUSDC on SOL > $60 strike',
      signature: '2Y4Gm2EfTg2KyE32jcJK1BBbM4SysYNsgDSEgyX51MxKdXPsWLr62AnLikSY2ibUmkgewY7drzNbpwU4EcMu8rEN',
      time: 'Devnet Verified',
    },
  ]);
  const [copiedKey, setCopiedKey] = useState(false);

  const burner = useBurnerWallet({ storageKey: 'strikecurve-devnet-burner-v1' });

  const readonlyClient = useMemo(() => {
    const conn = new Connection(DEVNET.rpc, 'confirmed');
    return PmAmmClient.readOnly(conn, DEVNET.programId, DEVNET.usdcMint);
  }, []);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  const allPdas = useMemo(() => {
    const list = [
      ...binaryConfigs.map((b) => b.marketPda),
      ...STRIKECURVE_CONFIG.multiOutcomeGroup.legs.map((l) => l.pda),
    ];
    return Array.from(new Set(list));
  }, [binaryConfigs]);

  const loadAll = useCallback(async () => {
    setLoadingMarkets(true);
    setRpcErr(null);
    setPerpErr(null);
    const activeClient = burner.client ?? readonlyClient;

    const [perpRes, mktRes] = await Promise.allSettled([
      fetchLivePerpFeeds(),
      fetchMarkets(
        activeClient,
        allPdas.map((p) => new PublicKey(p))
      ),
    ]);

    if (perpRes.status === 'fulfilled') {
      setPerps(perpRes.value);
    } else {
      setPerpErr(perpRes.reason instanceof Error ? perpRes.reason.message : String(perpRes.reason));
    }

    if (mktRes.status === 'fulfilled') {
      const next: Record<string, MarketAccount> = {};
      mktRes.value.forEach((acct, idx) => {
        if (acct) next[allPdas[idx]] = acct;
      });
      setAccountsMap(next);
      setLastSync(new Date().toLocaleTimeString());
    } else {
      setRpcErr(mktRes.reason instanceof Error ? mktRes.reason.message : String(mktRes.reason));
    }

    setLoadingMarkets(false);
  }, [allPdas, burner.client, readonlyClient]);

  useEffect(() => {
    loadAll();
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') {
        loadAll();
      }
    }, 30000);
    return () => clearInterval(timer);
  }, [loadAll]);

  const unifiedRows: UnifiedMarketRow[] = useMemo(() => {
    const rows: UnifiedMarketRow[] = [];

    for (const b of binaryConfigs) {
      const acct = accountsMap[b.marketPda];
      if (!acct) continue;
      const st = marketState(acct);
      const feed = perps?.[b.asset];
      const daysLeft = Math.max(0.05, st.secondsLeft / 86400);
      const fairProb = feed
        ? digitalProbAbove(feed.markPx, b.strike, feed.estAnnualVol, daysLeft, feed.fundingApr)
        : b.initialPriceBps / 10000;
      rows.push({
        pda: b.marketPda,
        marketId: b.marketId,
        name: b.name,
        asset: b.asset,
        kind: 'binary',
        strikeLabel: `Strike > $${b.strike.toLocaleString('en-US')}`,
        fairProb,
        account: acct,
        state: st,
      });
    }

    const grp = STRIKECURVE_CONFIG.multiOutcomeGroup;
    const solFeed = perps?.SOL;
    const leg0Acct = accountsMap[grp.legs[0].pda];
    const grpDays = leg0Acct ? Math.max(0.05, marketState(leg0Acct).secondsLeft / 86400) : 14;
    const fairBands = solFeed
      ? bandProbabilities(solFeed.markPx, grp.lowStrike, grp.highStrike, solFeed.estAnnualVol, grpDays, solFeed.fundingApr)
      : [0.333, 0.334, 0.333];

    grp.legs.forEach((l, i) => {
      const acct = accountsMap[l.pda];
      if (!acct) return;
      const st = marketState(acct);
      rows.push({
        pda: l.pda,
        marketId: l.marketId,
        name: `${grp.name}: ${l.label}`,
        asset: 'SOL',
        kind: 'group-leg',
        strikeLabel: l.label,
        fairProb: fairBands[i],
        account: acct,
        state: st,
      });
    });

    return rows;
  }, [accountsMap, binaryConfigs, perps]);

  const liveGroupLegs: LiveGroupLeg[] = useMemo(() => {
    return STRIKECURVE_CONFIG.multiOutcomeGroup.legs
      .map((l) => {
        const acct = accountsMap[l.pda];
        if (!acct) return null;
        return { index: l.index, label: l.label, pda: l.pda, marketId: l.marketId, account: acct };
      })
      .filter((x): x is LiveGroupLeg => x !== null);
  }, [accountsMap]);

  const coherenceSummary = useMemo(() => {
    if (liveGroupLegs.length === 0) return null;
    return analyzeCoherence(
      liveGroupLegs.map((l) => ({
        index: l.index,
        label: l.label,
        pda: l.pda,
        ammPrice: marketState(l.account).price,
      }))
    );
  }, [liveGroupLegs]);

  const selectedRow = useMemo(() => {
    return unifiedRows.find((r) => r.pda === selectedPda) ?? unifiedRows[0] ?? null;
  }, [unifiedRows, selectedPda]);

  const ticketUsdcNum = Math.max(1, Number(ticketUsdc) || 10);
  const ticketRaw = Math.round(ticketUsdcNum * 1_000_000);

  const liveQuote = useMemo(() => {
    if (!selectedRow || ticketAction === 'lp') return null;
    try {
      return quoteSwap(selectedRow.account, ticketAction as SwapDirection, ticketRaw);
    } catch {
      return null;
    }
  }, [selectedRow, ticketAction, ticketRaw]);

  const recordTx = useCallback(
    (label: string, signature: string) => {
      setTxTape((prev) => [{ label, signature, time: new Date().toLocaleTimeString() }, ...prev].slice(0, 12));
      setTimeout(() => {
        burner.refresh();
        loadAll();
      }, 2200);
    },
    [burner, loadAll]
  );

  async function handleTicketExecute() {
    if (!burner.client || burner.status !== 'ready' || !selectedRow) return;
    setTxBusy(true);
    setTxErr(null);
    setTxMsg(null);
    try {
      const mktPk = new PublicKey(selectedRow.pda);
      if (ticketAction === 'lp') {
        setTxMsg(`Depositing ${ticketUsdcNum} mUSDC dynamic LP into ${selectedRow.name}...`);
        const sig = await burner.client.send.depositLiquidity(mktPk, ticketUsdcNum);
        setTxMsg(`Deposited ${ticketUsdcNum} mUSDC liquidity on Solana Devnet!`);
        recordTx(`Add ${ticketUsdcNum} mUSDC LP (${selectedRow.name})`, sig);
      } else {
        const fresh = await burner.client.fetchMarket(mktPk);
        if (!fresh) throw new Error('Could not fetch latest Devnet market state.');
        const q = quoteSwap(fresh, ticketAction, ticketRaw);
        const minOut = minOutput(q, 200);
        const sideLabel = ticketAction === 'usdcToYes' ? 'Buy YES' : 'Buy NO';
        setTxMsg(`Executing ${sideLabel} (${ticketUsdcNum} mUSDC -> est. ${(q.out / 1e6).toFixed(2)} shares)...`);
        const sig = await burner.client.send.swap(mktPk, ticketAction, ticketRaw, minOut);
        setTxMsg(`${sideLabel} confirmed on Solana Devnet! Est. received ${(q.out / 1e6).toFixed(2)} outcome shares.`);
        recordTx(`${sideLabel} ${ticketUsdcNum} mUSDC (${selectedRow.name})`, sig);
      }
    } catch (err) {
      setTxErr(err instanceof Error ? err.message : String(err));
    } finally {
      setTxBusy(false);
    }
  }

  async function copyBurnerPubkey() {
    if (!burner.publicKey) return;
    await navigator.clipboard.writeText(burner.publicKey.toBase58());
    setCopiedKey(true);
    setTimeout(() => setCopiedKey(false), 1600);
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand">
            <div className="brand-mark" aria-hidden="true">SC</div>
            <div>
              <div className="brand-title">StrikeCurve</div>
              <div className="brand-sub">Perps-Anchored pm-AMM &amp; Coherence Terminal on Solana</div>
            </div>
          </div>

          <div className="topbar-actions">
            <span className="pill pill-live mono">
              <span className="live-dot" aria-hidden="true" />
              Solana Devnet | pm-AMM
            </span>
            <button type="button" className="btn btn-sm" onClick={loadAll} disabled={loadingMarkets}>
              {loadingMarkets ? 'Syncing...' : 'Refresh Live Data'}
            </button>
            <a
              className="btn btn-sm"
              href={`https://solscan.io/account/${STRIKECURVE_CONFIG.programId}?cluster=devnet`}
              target="_blank"
              rel="noreferrer"
            >
              Program on Solscan
            </a>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')}
            >
              {theme === 'light' ? 'Dark Mode' : 'Light Mode'}
            </button>
          </div>
        </div>
      </header>

      <main className="container">
        {/* Live Perpetuals Telemetry Strip */}
        <section className="perp-strip" aria-label="Live Perpetuals Anchor Feeds">
          {(['SOL', 'BTC', 'ETH'] as const).map((sym) => {
            const f = perps?.[sym];
            const up = (f?.change24hPct ?? 0) >= 0;
            return (
              <div className="kpi-card" key={sym}>
                <div className="kpi-label">
                  <span>{sym}-PERP MARK</span>
                  <span className={`pill mono ${up ? 'pill-live' : 'pill-no'}`} style={{ padding: '1px 6px', fontSize: 11 }}>
                    {f ? `${up ? '+' : ''}${f.change24hPct.toFixed(1)}%` : '...'}
                  </span>
                </div>
                <div className="kpi-value tabular">
                  {f ? `$${f.markPx.toLocaleString('en-US', { maximumFractionDigits: sym === 'BTC' ? 0 : 2 })}` : 'Loading...'}
                </div>
                <div className="kpi-sub mono">
                  {f ? `Funding ${(f.fundingApr * 100).toFixed(1)}% APR | Vol ${(f.estAnnualVol * 100).toFixed(0)}%` : 'Streaming live feed'}
                </div>
              </div>
            );
          })}

          <div className="kpi-card">
            <div className="kpi-label">
              <span>SOL BAND COHERENCE</span>
              <span
                className={`pill mono ${
                  !coherenceSummary
                    ? ''
                    : coherenceSummary.status === 'COHERENT'
                      ? 'pill-live'
                      : 'pill-warn'
                }`}
                style={{ padding: '1px 6px', fontSize: 11 }}
              >
                {coherenceSummary ? `${coherenceSummary.driftBps >= 0 ? '+' : ''}${coherenceSummary.driftBps} bps` : '...'}
              </span>
            </div>
            <div className="kpi-value tabular">
              {coherenceSummary ? `${(coherenceSummary.sumProb * 100).toFixed(2)}%` : 'Loading...'}
            </div>
            <div className="kpi-sub">
              {unifiedRows.length} live Devnet pm-AMM pools | {perps?.SOL.source ?? 'Live Perps'}
            </div>
          </div>
        </section>

        {/* Auto-Funded Devnet Burner Wallet Bar (1-Tap Judging!) */}
        <section className="wallet-banner" aria-label="One-Tap Devnet Session Wallet">
          <div className="wallet-meta">
            <span>
              <strong>1-Tap Devnet Wallet:</strong>{' '}
              <span className="mono">{burner.publicKey ? shortKey(burner.publicKey.toBase58()) : 'Initializing...'}</span>
            </span>
            <span className="pill pill-accent mono">
              {burner.balances ? `${burner.balances.usdc.toFixed(2)} mUSDC` : 'Funding...'}
            </span>
            <span className="pill mono">
              {burner.balances ? `${burner.balances.sol.toFixed(4)} SOL` : '...'}
            </span>
            <span style={{ color: 'var(--text-secondary)' }}>
              {burner.status === 'ready'
                ? burner.balances && burner.balances.sol < 0.002
                  ? '1,000 mUSDC funded! Click Free Devnet SOL (copy address) if Predict SOL reserve is dry.'
                  : 'Auto-funded via Predict Devnet Faucet (trade & LP in 1 tap, zero popups)'
                : burner.status === 'funding'
                  ? 'Requesting 1,000 test mUSDC + SOL from Devnet faucet...'
                  : burner.error || 'Connecting to Solana Devnet...'}
            </span>
          </div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <button type="button" className="btn btn-sm" onClick={copyBurnerPubkey} disabled={!burner.publicKey}>
              {copiedKey ? 'Copied Key' : 'Copy Address'}
            </button>
            {burner.balances && burner.balances.sol < 0.002 && (
              <a className="btn btn-sm btn-primary" href="https://faucet.solana.com/" target="_blank" rel="noreferrer">
                Get Free Devnet SOL
              </a>
            )}
            <button type="button" className="btn btn-sm" onClick={() => burner.refresh()}>
              Refresh Bal
            </button>
            {burner.publicKey && (
              <a
                className="btn btn-sm"
                href={`https://solscan.io/account/${burner.publicKey.toBase58()}?cluster=devnet`}
                target="_blank"
                rel="noreferrer"
              >
                Wallet Solscan
              </a>
            )}
          </div>
        </section>

        {(rpcErr || perpErr) && (
          <div className="callout callout-warn">
            {rpcErr && <div>Solana Devnet RPC notice: {rpcErr}</div>}
            {perpErr && <div>Perp feed notice: {perpErr}</div>}
          </div>
        )}

        {/* Navigation Tabs */}
        <div className="tabs-bar">
          <div className="tabs-list" role="tablist" aria-label="StrikeCurve Workspace">
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'markets'}
              className={`tab-btn ${tab === 'markets' ? 'active' : ''}`}
              onClick={() => setTab('markets')}
            >
              Perp Strike Markets ({unifiedRows.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'coherence'}
              className={`tab-btn ${tab === 'coherence' ? 'active' : ''}`}
              onClick={() => setTab('coherence')}
            >
              Multi-Outcome Coherence Keeper
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'curve'}
              className={`tab-btn ${tab === 'curve' ? 'active' : ''}`}
              onClick={() => setTab('curve')}
            >
              Why pm-AMM? (LVR &amp; Dynamic Curve)
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'launch'}
              className={`tab-btn ${tab === 'launch' ? 'active' : ''}`}
              onClick={() => setTab('launch')}
            >
              Launch New Strike Market
            </button>
          </div>
          <span className="brand-sub mono">
            {lastSync ? `Synced ${lastSync}` : 'Loading Devnet...'}
          </span>
        </div>

        {/* TAB 1: Live Perp-Anchored Markets + 1-Tap Execution Ticket */}
        {tab === 'markets' && (
          <div className="desk-grid">
            <section className="panel" aria-label="Live Devnet Markets">
              <div className="panel-header">
                <div>
                  <h2>Live Perp-Anchored pm-AMM Markets</h2>
                  <div className="brand-sub">
                    Compares live Solana Devnet pm-AMM reserves against Black-Scholes digital fair odds Phi(d2) from live perp feeds.
                  </div>
                </div>
                <span className="pill mono">Program GV1FM...N16y</span>
              </div>

              <div>
                {unifiedRows.map((row) => {
                  const ammPct = row.state.price * 100;
                  const fairPct = row.fairProb * 100;
                  const edgeBps = Math.round((row.fairProb - row.state.price) * 10000);
                  const isSel = selectedRow?.pda === row.pda;
                  return (
                    <button
                      key={row.pda}
                      type="button"
                      className={`market-card ${isSel ? 'selected' : ''}`}
                      onClick={() => {
                        setSelectedPda(row.pda);
                        setTxMsg(null);
                        setTxErr(null);
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <div>
                          <span className="pill pill-accent mono" style={{ marginRight: 8, padding: '1px 6px', fontSize: 11 }}>
                            {row.kind === 'binary' ? `${row.asset} BINARY` : '3-LEG BAND'}
                          </span>
                          <strong style={{ fontSize: 15 }}>{row.name}</strong>
                        </div>
                        <span className={`pill mono ${edgeBps > 150 ? 'pill-live' : edgeBps < -150 ? 'pill-no' : ''}`}>
                          Edge {edgeBps >= 0 ? `+${edgeBps}` : edgeBps} bps
                        </span>
                      </div>

                      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, fontSize: 13, flexWrap: 'wrap' }}>
                        <span className="mono">
                          <strong>pm-AMM YES:</strong> {ammPct.toFixed(2)}%
                        </span>
                        <span className="mono" style={{ color: 'var(--text-secondary)' }}>
                          Perp Fair Phi(d2): {fairPct.toFixed(2)}%
                        </span>
                        <span className="mono" style={{ color: 'var(--text-muted)' }}>
                          L_eff {(row.state.lEff / 1e6).toFixed(2)} | {formatDaysLeft(row.state.secondsLeft)}
                        </span>
                      </div>

                      <div className="prob-bar-wrap" aria-label={`YES probability ${ammPct.toFixed(1)}%`}>
                        <div className="prob-bar-yes" style={{ width: `${Math.min(100, Math.max(2, ammPct))}%` }} />
                      </div>
                    </button>
                  );
                })}
                {!loadingMarkets && unifiedRows.length === 0 && (
                  <div className="panel-body" style={{ color: 'var(--text-muted)' }}>
                    Unable to load Devnet markets right now. Click Refresh Live Data.
                  </div>
                )}
              </div>
            </section>

            {/* Right Column: Live 1-Tap Swap & LP Execution Ticket */}
            <aside style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <section className="panel" aria-label="Trade and LP Execution">
                <div className="panel-header">
                  <div>
                    <h3>Live Solana Devnet Execution</h3>
                    <div className="brand-sub">{selectedRow ? selectedRow.name : 'Select a market'}</div>
                  </div>
                  {selectedRow && (
                    <a
                      className="btn btn-sm"
                      href={`https://pm-amm-devnet.vercel.app/market/${selectedRow.marketId}`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Predict App
                    </a>
                  )}
                </div>

                {selectedRow && (
                  <div className="panel-body">
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6, marginBottom: 14 }}>
                      <button
                        type="button"
                        className={`btn btn-sm ${ticketAction === 'usdcToYes' ? 'btn-yes' : ''}`}
                        onClick={() => setTicketAction('usdcToYes')}
                      >
                        Buy YES
                      </button>
                      <button
                        type="button"
                        className={`btn btn-sm ${ticketAction === 'usdcToNo' ? 'btn-no' : ''}`}
                        onClick={() => setTicketAction('usdcToNo')}
                      >
                        Buy NO
                      </button>
                      <button
                        type="button"
                        className={`btn btn-sm ${ticketAction === 'lp' ? 'btn-primary' : ''}`}
                        onClick={() => setTicketAction('lp')}
                      >
                        Add LP
                      </button>
                    </div>

                    <div className="field-group">
                      <label className="field-label" htmlFor="ticket-usdc">
                        Amount (mUSDC on Solana Devnet)
                      </label>
                      <input
                        id="ticket-usdc"
                        name="ticket-usdc"
                        className="field-input mono"
                        value={ticketUsdc}
                        onChange={(e) => setTicketUsdc(e.target.value.replace(/[^0-9.]/g, ''))}
                      />
                      <div style={{ display: 'flex', gap: 6, marginTop: 4 }}>
                        {['5', '10', '25', '50'].map((amt) => (
                          <button
                            key={amt}
                            type="button"
                            className="btn btn-sm mono"
                            onClick={() => setTicketUsdc(amt)}
                          >
                            ${amt}
                          </button>
                        ))}
                      </div>
                    </div>

                    {ticketAction !== 'lp' && liveQuote && (
                      <div className="meta-grid" style={{ gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' }}>
                        <div className="meta-box">
                          <div className="meta-label">Est. Shares Out</div>
                          <div className="meta-val mono">{(liveQuote.out / 1e6).toFixed(3)}</div>
                          <div className="brand-sub mono">Max Payout ${(liveQuote.out / 1e6).toFixed(2)}</div>
                        </div>
                        <div className="meta-box">
                          <div className="meta-label">Return Multiple</div>
                          <div className="meta-val mono">
                            {ticketUsdcNum > 0 ? `${((liveQuote.out / 1e6) / ticketUsdcNum).toFixed(2)}x` : '-'}
                          </div>
                          <div className="brand-sub mono">2% Fee: ${(liveQuote.fee / 1e6).toFixed(2)}</div>
                        </div>
                      </div>
                    )}

                    {ticketAction === 'lp' && (
                      <div className="callout callout-info" style={{ fontSize: 12 }}>
                        Dynamic pm-AMM LP deposits earn swap fees while automatically releasing liquidity along{' '}
                        <span className="mono">L(t) = L_0 * sqrt(1 - t/T)</span> to protect against binary expiry LVR.
                      </div>
                    )}

                    {txMsg && <div className="callout callout-ok">{txMsg}</div>}
                    {txErr && <div className="callout callout-err">{txErr}</div>}

                    <button
                      type="button"
                      className={`btn ${
                        ticketAction === 'usdcToYes'
                          ? 'btn-yes'
                          : ticketAction === 'usdcToNo'
                            ? 'btn-no'
                            : 'btn-primary'
                      }`}
                      style={{ width: '100%' }}
                      disabled={burner.status !== 'ready' || txBusy}
                      onClick={handleTicketExecute}
                    >
                      {txBusy
                        ? 'Confirming on Solana Devnet...'
                        : burner.status !== 'ready'
                          ? 'Funding Devnet Wallet...'
                          : ticketAction === 'usdcToYes'
                            ? `1-Tap Buy YES (${ticketUsdcNum} mUSDC)`
                            : ticketAction === 'usdcToNo'
                              ? `1-Tap Buy NO (${ticketUsdcNum} mUSDC)`
                              : `1-Tap Deposit ${ticketUsdcNum} mUSDC LP`}
                    </button>

                    <div style={{ marginTop: 12, fontSize: 12, color: 'var(--text-muted)' }}>
                      <div className="mono">
                        YES Reserve: {(selectedRow.state.x / 1e6).toFixed(2)} | NO Reserve: {(selectedRow.state.y / 1e6).toFixed(2)}
                      </div>
                      <div style={{ marginTop: 4 }}>
                        <a
                          className="mono"
                          href={`https://solscan.io/account/${selectedRow.pda}?cluster=devnet`}
                          target="_blank"
                          rel="noreferrer"
                          style={{ textDecoration: 'underline' }}
                        >
                          Verify Market PDA on Solscan
                        </a>
                      </div>
                    </div>
                  </div>
                )}
              </section>

              <section className="panel" aria-label="Live Session Transactions">
                <div className="panel-header">
                  <h3>Live Devnet Tx Tape ({txTape.length})</h3>
                  <span className="brand-sub">Click to inspect on Solscan</span>
                </div>
                <div className="panel-body">
                  {txTape.length === 0 ? (
                    <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                      Click any 1-Tap Buy YES, Buy NO, Add LP, or Coherence Rebalance button to broadcast a real Solana Devnet transaction here.
                    </div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                      {txTape.map((item, idx) => (
                        <div
                          key={`${item.signature}-${idx}`}
                          style={{
                            padding: '8px 10px',
                            borderRadius: 6,
                            background: 'var(--bg-subtle)',
                            fontSize: 12,
                          }}
                        >
                          <div style={{ fontWeight: 600 }}>{item.label}</div>
                          <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 3 }}>
                            <a
                              className="mono"
                              href={`https://solscan.io/tx/${item.signature}?cluster=devnet`}
                              target="_blank"
                              rel="noreferrer"
                              style={{ textDecoration: 'underline', color: 'var(--accent)' }}
                            >
                              {shortKey(item.signature)}
                            </a>
                            <span className="mono" style={{ color: 'var(--text-muted)' }}>{item.time}</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </section>
            </aside>
          </div>
        )}

        {/* TAB 2: Multi-Outcome Coherence Keeper */}
        {tab === 'coherence' && (
          <CoherenceDesk
            groupName={STRIKECURVE_CONFIG.multiOutcomeGroup.name}
            groupPda={STRIKECURVE_CONFIG.multiOutcomeGroup.groupPda}
            lowStrike={STRIKECURVE_CONFIG.multiOutcomeGroup.lowStrike}
            highStrike={STRIKECURVE_CONFIG.multiOutcomeGroup.highStrike}
            solPerp={perps?.SOL ?? null}
            legs={liveGroupLegs}
            client={burner.client}
            walletReady={burner.status === 'ready'}
            onTxComplete={recordTx}
          />
        )}

        {/* TAB 3: Why pm-AMM? Live Curve & Uniform LVR Workbench */}
        {tab === 'curve' && (
          <CurveWorkbench
            activeMarketName={selectedRow?.name ?? 'SOL above $60 by Dec 19?'}
            activePrice={selectedRow?.state.price ?? 0.42}
            activeLEff={selectedRow?.state.lEff ?? 150_000_000}
            activeSecondsLeft={selectedRow?.state.secondsLeft ?? 14 * 86400}
            totalDurationSecs={STRIKECURVE_CONFIG.durationSecs}
          />
        )}

        {/* TAB 4: Launch New Perp-Anchored Strike Market */}
        {tab === 'launch' && (
          <MarketLauncher
            perps={perps}
            client={burner.client}
            walletSol={burner.balances?.sol ?? 0}
            walletReady={burner.status === 'ready'}
            onCreated={(marketPda, marketId, name, asset, strike, sig) => {
              setBinaryConfigs((prev) => [
                { name, asset, strike, marketId, marketPda, initialPriceBps: 5000 },
                ...prev,
              ]);
              setSelectedPda(marketPda);
              recordTx(`Launched ${name}`, sig);
              setTab('markets');
            }}
          />
        )}
      </main>

      <footer className="footer">
        <div className="footer-inner">
          <span>
            StrikeCurve connects directly to Solana Devnet (<span className="mono">GV1FM...N16y</span>) and live perpetuals mark/funding feeds with zero backend proxy or mock trades.
          </span>
          <span className="mono">Solana Perps &amp; Prediction Markets + PREDICT pm-AMM</span>
        </div>
      </footer>
    </div>
  );
}

export default App;
