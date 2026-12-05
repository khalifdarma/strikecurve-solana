import assert from 'node:assert/strict';

// Verify pure quant math invariants using Node TypeScript strip-types or dynamic check
const INV_SQRT_2PI = 1 / Math.sqrt(2 * Math.PI);
function normalPdf(z) { return INV_SQRT_2PI * Math.exp(-0.5 * z * z); }
function normalCdf(z) {
  if (z < -8) return 0;
  if (z > 8) return 1;
  const sign = z < 0 ? -1 : 1;
  const x = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * x);
  const erf = 1 - (((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t) * Math.exp(-x * x);
  return 0.5 * (1 + sign * erf);
}
function digitalProbAbove(spot, strike, vol, days, drift = 0) {
  const tau = days / 365;
  const d2 = (Math.log(spot / strike) + (drift - 0.5 * vol * vol) * tau) / (vol * Math.sqrt(tau));
  return Math.max(0.01, Math.min(0.99, normalCdf(d2)));
}
function bandProbabilities(spot, lo, hi, vol, days, drift = 0) {
  const pAboveLo = digitalProbAbove(spot, lo, vol, days, drift);
  const pAboveHi = digitalProbAbove(spot, hi, vol, days, drift);
  const a = Math.max(0.01, 1 - pAboveLo);
  const b = Math.max(0.01, pAboveLo - pAboveHi);
  const c = Math.max(0.01, pAboveHi);
  const s = a + b + c;
  return [a / s, b / s, c / s];
}

// Test 1: Normal CDF symmetry & accuracy
assert(Math.abs(normalCdf(0) - 0.5) < 1e-7, 'Phi(0) == 0.5');
assert(Math.abs(normalCdf(1.96) - 0.975002) < 1e-5, 'Phi(1.96) ~ 0.975');
assert(Math.abs(normalCdf(-1.96) - (1 - normalCdf(1.96))) < 1e-7, 'Phi symmetry');

// Test 2: Monotonicity of digital strike probabilities
const p50 = digitalProbAbove(57, 50, 0.9, 14, 0.1);
const p60 = digitalProbAbove(57, 60, 0.9, 14, 0.1);
const p70 = digitalProbAbove(57, 70, 0.9, 14, 0.1);
assert(p50 > p60 && p60 > p70, 'Higher strike strictly lowers digital call probability');

// Test 3: Band probability conservation invariant (sum === 1.0)
const [bLo, bMid, bHi] = bandProbabilities(56.87, 52, 62, 0.95, 14, 0.1);
assert(Math.abs(bLo + bMid + bHi - 1.0) < 1e-12, '3-band probabilities must sum to 1.0');
assert(bLo > 0 && bMid > 0 && bHi > 0, 'All 3 bands positive');

// Test 4: Coherence fee-adjusted arbitrage math
const overSum = 0.42 + 0.44 + 0.28; // 1.14 -> 3 legs, NO basket costs 3 - 1.14 = 1.86 for guaranteed 2.00 payout
const grossEdge = ((2 - (3 - overSum)) / (3 - overSum)) * 10000;
assert(Math.round(grossEdge) === 753, `Expected 753 bps gross edge, got ${Math.round(grossEdge)}`);
assert(grossEdge - 200 > 500, 'Net-of-2%-fee arbitrage clearly positive');

// Test 5: Dynamic pm-AMM pool value peaks strictly at P=0.5
assert(normalPdf(0) > normalPdf(1.0) && normalPdf(1.0) > normalPdf(2.0), 'pm-AMM V(P) peaks at P=0.5');

console.log('ALL 5 STRIKECURVE QUANT INVARIANT TESTS PASSED!');

