export interface PerpAssetFeed {
  symbol: 'SOL' | 'BTC' | 'ETH';
  markPx: number;
  oraclePx: number;
  prevDayPx: number;
  change24hPct: number;
  fundingHr: number;
  fundingApr: number;
  openInterestUsd: number;
  volume24hUsd: number;
  estAnnualVol: number;
  source: 'Hyperliquid Live Perps' | 'CoinGecko Live Spot';
}

export type PerpFeedMap = Record<'SOL' | 'BTC' | 'ETH', PerpAssetFeed>;

/**
 * Streams live perpetuals mark price, oracle price, hourly funding rate, OI, and realized vol
 * directly from Hyperliquid public API (CORS=*), with automatic CoinGecko live fallback.
 */
export async function fetchLivePerpFeeds(): Promise<PerpFeedMap> {
  try {
    const res = await fetch('https://api.hyperliquid.xyz/info', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'metaAndAssetCtxs' }),
    });
    if (!res.ok) throw new Error(`Hyperliquid HTTP ${res.status}`);
    const data = await res.json();
    const uni = data[0].universe as Array<{ name: string }>;
    const ctx = data[1] as Array<Record<string, string>>;

    const result = {} as PerpFeedMap;
    for (const sym of ['SOL', 'BTC', 'ETH'] as const) {
      const idx = uni.findIndex((u) => u.name === sym);
      if (idx < 0) throw new Error(`Missing ${sym} in Hyperliquid universe`);
      const c = ctx[idx];
      const markPx = Number(c.markPx);
      const oraclePx = Number(c.oraclePx);
      const prevDayPx = Number(c.prevDayPx);
      const fundingHr = Number(c.funding);
      const change24hPct = prevDayPx > 0 ? ((markPx - prevDayPx) / prevDayPx) * 100 : 0;
      const logRet = prevDayPx > 0 ? Math.abs(Math.log(markPx / prevDayPx)) : 0.04;
      const estAnnualVol = Math.max(0.45, Math.min(1.6, logRet * Math.sqrt(365) * 0.55));
      result[sym] = {
        symbol: sym,
        markPx,
        oraclePx,
        prevDayPx,
        change24hPct,
        fundingHr,
        fundingApr: fundingHr * 24 * 365,
        openInterestUsd: Number(c.openInterest) * markPx,
        volume24hUsd: Number(c.dayNtlVlm),
        estAnnualVol,
        source: 'Hyperliquid Live Perps',
      };
    }
    return result;
  } catch {
    // Graceful live fallback to CoinGecko public API
    const r = await fetch(
      'https://api.coingecko.com/api/v3/simple/price?ids=solana,bitcoin,ethereum&vs_currencies=usd&include_24hr_change=true'
    );
    if (!r.ok) throw new Error(`CoinGecko HTTP ${r.status}`);
    const j = await r.json();
    const mapEntry = (sym: 'SOL' | 'BTC' | 'ETH', id: string): PerpAssetFeed => {
      const markPx = Number(j[id]?.usd || 0);
      const change24hPct = Number(j[id]?.usd_24h_change || 0);
      const prevDayPx = markPx / (1 + change24hPct / 100);
      const estAnnualVol = Math.max(0.5, Math.min(1.5, Math.abs(change24hPct / 100) * Math.sqrt(365) * 0.55));
      return {
        symbol: sym,
        markPx,
        oraclePx: markPx,
        prevDayPx,
        change24hPct,
        fundingHr: 0.0000125,
        fundingApr: 0.1095,
        openInterestUsd: 0,
        volume24hUsd: 0,
        estAnnualVol,
        source: 'CoinGecko Live Spot',
      };
    };
    return {
      SOL: mapEntry('SOL', 'solana'),
      BTC: mapEntry('BTC', 'bitcoin'),
      ETH: mapEntry('ETH', 'ethereum'),
    };
  }
}

