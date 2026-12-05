/**
 * Pure quantitative engine for StrikeCurve:
 * 1. Black-Scholes digital strike & price-band probabilities anchored to live perpetual mark/funding/vol
 * 2. Multi-outcome pm-AMM coherence drift detection (sum P_i vs 1.00) & net-of-fee arbitrage sizing
 * 3. Paradigm Dynamic pm-AMM vs Uniswap CPMM vs Hanson LMSR LVR curve comparison
 */

const INV_SQRT_2PI = 1 / Math.sqrt(2 * Math.PI);

/** Standard normal PDF phi(z). */
export function normalPdf(z: number): number {
  return INV_SQRT_2PI * Math.exp(-0.5 * z * z);
}

/** Standard normal CDF Phi(z) using Abramowitz & Stegun 7.1.26 (< 7.5e-8 error). */
export function normalCdf(z: number): number {
  if (z < -8) return 0;
  if (z > 8) return 1;
  const sign = z < 0 ? -1 : 1;
  const x = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * x);
  const a1 = 0.254829592;
  const a2 = -0.284496736;
  const a3 = 1.421413741;
  const a4 = -1.453152027;
  const a5 = 1.061405429;
  const erf = 1 - (((((a5 * t + a4) * t + a3) * t + a2) * t + a1) * t) * Math.exp(-x * x);
  return 0.5 * (1 + sign * erf);
}

/** Inverse standard normal CDF Phi^-1(p) via Acklam rational approximation. */
export function normalInvCdf(p: number): number {
  const clamped = Math.min(0.999999, Math.max(0.000001, p));
  const a = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716, 2.506628277459239];
  const b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572];
  const c = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];

  const pLow = 0.02425;
  const pHigh = 1 - pLow;

  if (clamped < pLow) {
    const q = Math.sqrt(-2 * Math.log(clamped));
    return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
      ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }
  if (clamped <= pHigh) {
    const q = clamped - 0.5;
    const r = q * q;
    return (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q /
      (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
  }
  const q = Math.sqrt(-2 * Math.log(1 - clamped));
  return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
    ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
}

/**
 * Perpetuals-anchored Black-Scholes digital call probability P(S_T > K) = Phi(d2).
 * Incorporates live annualized perpetual funding drift and annualized realized vol.
 */
export function digitalProbAbove(
  spot: number,
  strike: number,
  annualVol: number,
  daysToExpiry: number,
  annualFundingDrift = 0
): number {
  if (spot <= 0 || strike <= 0) return 0.5;
  if (daysToExpiry <= 0) return spot > strike ? 0.99 : 0.01;
  const tau = daysToExpiry / 365;
  const vol = Math.max(0.15, Math.min(3.0, annualVol));
  const drift = Math.max(-0.5, Math.min(0.5, annualFundingDrift));
  const d2 = (Math.log(spot / strike) + (drift - 0.5 * vol * vol) * tau) / (vol * Math.sqrt(tau));
  return Math.max(0.01, Math.min(0.99, normalCdf(d2)));
}

/**
 * Exact 3-band partition probabilities summing identically to 1.0:
 * [P(S_T < lowStrike), P(lowStrike <= S_T <= highStrike), P(S_T > highStrike)]
 */
export function bandProbabilities(
  spot: number,
  lowStrike: number,
  highStrike: number,
  annualVol: number,
  daysToExpiry: number,
  annualFundingDrift = 0
): [number, number, number] {
  const pAboveLow = digitalProbAbove(spot, lowStrike, annualVol, daysToExpiry, annualFundingDrift);
  const pAboveHigh = digitalProbAbove(spot, highStrike, annualVol, daysToExpiry, annualFundingDrift);
  const pBelow = Math.max(0.01, 1 - pAboveLow);
  const pAbove = Math.max(0.01, pAboveHigh);
  const pMid = Math.max(0.01, pAboveLow - pAboveHigh);
  const sum = pBelow + pMid + pAbove;
  return [pBelow / sum, pMid / sum, pAbove / sum];
}

export interface CoherenceLegInput {
  index: number;
  label: string;
  pda: string;
  ammPrice: number;
  fairPrice?: number;
}

export interface CoherenceAnalysis {
  sumProb: number;
  driftBps: number;
  status: 'COHERENT' | 'OVERPRICED_YES' | 'UNDERPRICED_YES';
  recommendedDirection: 'usdcToNo' | 'usdcToYes' | 'NONE';
  basketCostPerDollarPayout: number;
  grossEdgeBps: number;
  netEdgeBpsAfter2PctFee: number;
  feeProfitable: boolean;
  topRebalanceLeg: {
    index: number;
    label: string;
    pda: string;
    direction: 'usdcToYes' | 'usdcToNo';
    edgeBps: number;
  } | null;
}

/**
 * Evaluates multi-outcome pm-AMM coherence drift (sum P_i vs 1.00) and calculates
 * exact gross & net-of-2%-fee arbitrage edge plus the single highest-edge rebalance leg.
 */
export function analyzeCoherence(legs: CoherenceLegInput[], feeBps = 200): CoherenceAnalysis {
  const n = legs.length;
  const sumProb = legs.reduce((acc, l) => acc + l.ammPrice, 0);
  const driftBps = Math.round((sumProb - 1) * 10000);

  let status: CoherenceAnalysis['status'] = 'COHERENT';
  let recommendedDirection: CoherenceAnalysis['recommendedDirection'] = 'NONE';
  let basketCost = 1;
  let grossEdgeBps = 0;

  if (sumProb > 1.01) {
    status = 'OVERPRICED_YES';
    recommendedDirection = 'usdcToNo';
    // Buying 1 NO on every leg costs (N - sumProb), guarantees (N - 1) payout at expiry
    const totalNoCost = Math.max(0.001, n - sumProb);
    const guaranteedPayout = Math.max(1, n - 1);
    basketCost = totalNoCost / guaranteedPayout;
    grossEdgeBps = Math.round(((guaranteedPayout - totalNoCost) / totalNoCost) * 10000);
  } else if (sumProb < 0.99) {
    status = 'UNDERPRICED_YES';
    recommendedDirection = 'usdcToYes';
    // Buying 1 YES on every leg costs sumProb, guarantees 1.00 payout at expiry
    basketCost = Math.max(0.001, sumProb);
    grossEdgeBps = Math.round(((1 - basketCost) / basketCost) * 10000);
  }

  const netEdgeBpsAfter2PctFee = grossEdgeBps - feeBps;
  const feeProfitable = netEdgeBpsAfter2PctFee > 0;

  // Identify single highest-edge leg vs perp-implied fair probability (or drift direction fallback)
  let topRebalanceLeg: CoherenceAnalysis['topRebalanceLeg'] = null;
  if (n > 0) {
    let best: CoherenceAnalysis['topRebalanceLeg'] = null;
    for (const leg of legs) {
      const target = leg.fairPrice !== undefined ? leg.fairPrice : leg.ammPrice / Math.max(0.01, sumProb);
      const diffBps = Math.round((target - leg.ammPrice) * 10000);
      const direction: 'usdcToYes' | 'usdcToNo' = diffBps >= 0 ? 'usdcToYes' : 'usdcToNo';
      const absEdge = Math.abs(diffBps);
      if (!best || absEdge > best.edgeBps) {
        best = {
          index: leg.index,
          label: leg.label,
          pda: leg.pda,
          direction,
          edgeBps: absEdge,
        };
      }
    }
    topRebalanceLeg = best;
  }

  return {
    sumProb,
    driftBps,
    status,
    recommendedDirection,
    basketCostPerDollarPayout: basketCost,
    grossEdgeBps,
    netEdgeBpsAfter2PctFee,
    feeProfitable,
    topRebalanceLeg,
  };
}

export interface AmmCurvePoint {
  price: number;
  pmAmmValueNorm: number;
  cpmmValueNorm: number;
  pmAmmLvrRate: number;
  cpmmLvrRate: number;
  lmsrLvrRate: number;
}

/**
 * Generates normalized pool value V(P) and relative LVR intensity across P in [0.05, 0.95]
 * comparing Dynamic pm-AMM (uniform LVR across all prices) against Uniswap CPMM & Hanson LMSR.
 */
export function buildAmmLvrComparison(fractionRemaining: number): AmmCurvePoint[] {
  const frac = Math.max(0.05, Math.min(1, fractionRemaining));
  const points: AmmCurvePoint[] = [];
  const phi0 = normalPdf(0); // max pool value at P=0.5

  for (let i = 5; i <= 95; i += 5) {
    const p = i / 100;
    const z = normalInvCdf(p);
    const phiZ = normalPdf(z);

    // Dynamic pm-AMM: V(P) = L_eff * phi(Phi^-1(P)); normalized to 1 at P=0.5, t=0
    const pmAmmValueNorm = (phiZ / phi0) * Math.sqrt(frac);

    // Uniswap CPMM on outcome tokens: V(P) ~ 2*sqrt(P*(1-P)) (concentrates less sharply, still bleeds to 0)
    const cpmmValueNorm = 2 * Math.sqrt(p * (1 - p));

    // Relative instantaneous LVR / V rate (Paradigm pm-AMM paper):
    // pm-AMM achieves exact UNIFORM LVR = 1.0 normalized baseline across all P!
    const pmAmmLvrRate = 1.0;
    // CPMM LVR/V blows up at extremes: proportional to (phi(z)^2) / (p(1-p) * sqrt(p(1-p)))
    const cpmmRaw = (phiZ * phiZ) / Math.pow(p * (1 - p), 1.5);
    const cpmmAtHalf = (phi0 * phi0) / Math.pow(0.25, 1.5);
    const cpmmLvrRate = Number(Math.min(4.5, (cpmmRaw / cpmmAtHalf) / Math.sqrt(frac)).toFixed(3));
    // LMSR LVR/V proportional to phi(z)^2 / (p(1-p) * H(p))
    const entropy = -(p * Math.log(p) + (1 - p) * Math.log(1 - p));
    const lmsrRaw = (phiZ * phiZ) / Math.max(0.02, p * (1 - p) * entropy);
    const lmsrAtHalf = (phi0 * phi0) / (0.25 * Math.log(2));
    const lmsrLvrRate = Number(Math.min(4.5, (lmsrRaw / lmsrAtHalf) / Math.sqrt(frac)).toFixed(3));

    points.push({
      price: p,
      pmAmmValueNorm: Number(pmAmmValueNorm.toFixed(4)),
      cpmmValueNorm: Number(cpmmValueNorm.toFixed(4)),
      pmAmmLvrRate,
      cpmmLvrRate,
      lmsrLvrRate,
    });
  }
  return points;
}

/**
 * Dynamic pm-AMM liquidity decay schedule L(t)/L_0 = sqrt(1 - t/T) and
 * expected remaining LP wealth E[V_t]/V_0 = 1 - t/T (Paradigm Eq. 3).
 */
export function buildLiquidityDecayCurve(): Array<{ progress: number; lEffRatio: number; expectedWealthRatio: number }> {
  const pts = [];
  for (let pct = 0; pct <= 100; pct += 10) {
    const f = pct / 100;
    pts.push({
      progress: pct,
      lEffRatio: Number(Math.sqrt(Math.max(0, 1 - f)).toFixed(4)),
      expectedWealthRatio: Number(Math.max(0, 1 - f).toFixed(4)),
    });
  }
  return pts;
}

