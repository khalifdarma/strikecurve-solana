# StrikeCurve

**Perpetuals-Anchored Price-Range Prediction Markets & Multi-Outcome Coherence Engine built on Solana's Paradigm Dynamic `pm-AMM` (`GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y`).**

Built for the **Solana Perps & Prediction Markets Hackathon** (Main Track + **Best use of the pm-AMM by PREDICT** Sponsor Bounty).

[![Network](https://img.shields.io/badge/Solana-Devnet%20Live-0f4c81)](https://solscan.io/account/GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y?cluster=devnet)
[![License: MIT](https://img.shields.io/badge/License-MIT-334155.svg)](./LICENSE)

![StrikeCurve Live Terminal](./docs/screenshots/cover-banner.png)

---

## Live Deployment & Verification Links

| Component | Live Link |
| --- | --- |
| **Live 1-Tap Trading Terminal (GitHub Pages)** | https://khalifdarma.github.io/strikecurve-solana/ |
| **Solana Devnet pm-AMM Program** | https://solscan.io/account/GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y?cluster=devnet |
| **Multi-Outcome SOL Band Group PDA** | https://solscan.io/account/GYHUREXPUe4qc1wsXQxsHQrhrUv2fw4bDMjxXEKkDrH3?cluster=devnet |
| **Binary Market: SOL > $60 (Predict App)** | https://pm-amm-devnet.vercel.app/market/11777695037374 |
| **Binary Market: BTC > $48,000 (Predict App)** | https://pm-amm-devnet.vercel.app/market/242877651294233 |
| **Binary Market: ETH > $1,500 (Predict App)** | https://pm-amm-devnet.vercel.app/market/251319877221911 |
| **Demo Video (YouTube)** | *(added once YouTube upload completes)* |

---

## The Problem StrikeCurve Solves

1. **Perpetuals Traders Need Zero-Liquidation Strike Exposure:**
   Leveraged perpetuals on SOL, BTC, and ETH liquidate traders on intraday wicks even when their medium-term directional view is right. Binary strike markets ("Will SOL close above $60 by Dec 19?") and price-band partitions ("SOL < $52 / $52 to $62 / > $62") cap downside strictly to the premium paid with zero margin calls.
2. **Prediction Market Traders Lack a Live Perpetuals Fair-Value Anchor:**
   Without live Black-Scholes digital probabilities (`Phi(d2)`) anchored to real-time perpetual mark prices, funding drift, and realized volatility, traders cannot tell whether an on-chain outcome pool is cheap or rich.
3. **Predict pm-AMM Multi-Outcome Probability Drift (`sum P_i != 1.00`):**
   As noted in `predict-pm-amm.dev` (§5 & §7), each leg of a multi-outcome `pm-AMM` group runs as an independent binary pool, so probabilities drift away from summing to 100% between trades. StrikeCurve ships a live **Multi-Outcome Coherence Keeper** that reads every leg in one batched RPC call, computes exact net-of-2%-fee arbitrage edge, and lets any trader execute a 1-tap single-leg rebalance or full 3-leg coherence basket directly on Solana Devnet.

---

## Why the Paradigm Dynamic pm-AMM (vs Order Books, CPMM, LMSR, Parimutuel)

Paradigm's `pm-AMM` assumes an underlying Gaussian score process (`price minus strike`) whose terminal sign settles the binary contract. Crypto perpetual price-vs-strike markets are the exact mathematical fit for this curve:

- **vs. Order Books:** Weekly strike ladders and multi-band ranges suffer severe market-maker cold start. The `pm-AMM` provides continuous two-sided liquidity from `t = 0` via a single `mUSDC` deposit at any custom seed price (`initialPriceBps`).
- **vs. Uniswap Constant-Product AMM (CPMM):** CPMM LPs lose nearly 100% of pool value at binary expiry and suffer spiking LVR near `P -> 0` and `P -> 1`. The dynamic `pm-AMM` concentrates value along `V(P) = L_eff * phi(Phi^-1(P))` and continuously withdraws liquidity along `L(t) = L_0 * sqrt(T - t)`, achieving **uniform LVR across all probabilities** and preserving ~50% expected LP wealth.
- **vs. Hanson LMSR:** LMSR imposes fixed worst-case subsidy loss independent of time-to-expiry and does not scale liquidity down as option gamma spikes near settlement.
- **vs. Parimutuel Pools:** Parimutuel odds stay uncertain until lock and offer no live secondary exit. On Predict's `pm-AMM`, traders get deterministic 2% swap execution in both directions and free `YES <-> NO` swaps anytime, with on-chain solvency checked on every swap.

StrikeCurve includes an interactive **Why pm-AMM? Live Curve & LVR Workbench** anchored to the active Devnet pool's real `L_eff` and reserves `(x, y)`.

---

## Live On-Chain Proof on Solana Devnet

All 6 markets expire **Dec 19, 2026** (live throughout the Dec 8 to Dec 15 judging window). Complete deployment & tx hashes are recorded in [deployment.json](./deployment.json).

### Deployed Live Markets (`GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y`)

| Market | Type | Live PDA | Market ID | Seeded Liquidity |
| --- | --- | --- | --- | --- |
| **SOL Price Band Dec 19** (`< $52`, `$52-$62`, `> $62`) | 3-Leg Multi-Outcome Group | `GYHUREXPUe4qc1wsXQxsHQrhrUv2fw4bDMjxXEKkDrH3` | Group `209524245098910` | `360 mUSDC` (`120` / leg) |
| **SOL above $60 by Dec 19?** | Binary Perp Strike | `GVH8DbLkfGq2Nf3mxnEMu7t58cJMSkrrHKmisWS8pWAf` | `11777695037374` | `210 mUSDC` (`180` + `30` LP) |
| **BTC above $48,000 by Dec 19?** | Binary Perp Strike | `BCc3vrY1tFbfSxVCfwcBvymFPysJEtgoYhLVm5JkBvjB` | `242877651294233` | `140 mUSDC` |
| **ETH above $1,500 by Dec 19?** | Binary Perp Strike | `E1eJC4ANMPBfE8VLzqYJ8Wq3J6WabtftX2Tw3jpBefSr` | `251319877221911` | `120 mUSDC` |

### Selected Verified Solana Devnet Transactions

- Create `SOL above $60` binary strike: `27iWuaktbHFzLcw18YSRUk9NCojMZ66LtH3aayWmKDxYu6pnzgXADmmwJTSDaWNT5tpZ9NWZa5xLB5nkHGuGCQSz`
- Create `BTC above $48,000` binary strike: `24Tv7Jpxd9RR2RCAgQ9Rde6THLTWhCN3SVpBVsqrMmpABENHMPGWEERhnte6PsV6FUZhJA3m7s1B9bqvusGeZF4t`
- Create `ETH above $1,500` binary strike: `vAMbwzqQeYpGShUTCiY1TukzUpi79jHqeepQhpwbvoKpoR4XajZ9Vh6cBJEFfNjDBwQcQcJdqGTRzNHXPEcgfkC`
- Swap 35 mUSDC YES on `SOL $52-$62` band leg: `5gTZ6F4M9yBuX5MecQXG5PWbmrXKnwXJQY6Jpk4M43khCzEuosxrLJAF7rDApP4v39KM4h4wnUzvoeVprsZDis4i`
- Swap 30 mUSDC YES on `SOL > $62` band leg (induces live `+3,231 bps` multi-outcome coherence arb): `4TJhkWtcnwU3FpvhBLrDWXyFMPaaNQ2QcMtKcsgZhLc1G8T14Bue1FuCYTKWddgeARXjNifiaUc1QWUGYz857GjL`
- Deposit 30 mUSDC Dynamic LP on `SOL > $60`: `2FdHkcNVQwThgGEEo579YSCexCDM9tjEmBjJtc6GwGaJv451jedNT6vDeAWD187B4yRgwkPPfsBy7yHnTF9fg3tu`

---

## Try It in 15 Seconds (Zero Wallet Setup Needed)

1. Open the live web terminal: **https://khalifdarma.github.io/strikecurve-solana/**
2. On first load, StrikeCurve's integrated **Predict Devnet Burner Wallet** (`useBurnerWallet`) automatically creates a Devnet keypair and claims **`1,000 mUSDC` + Devnet SOL** from `pm-amm-devnet.vercel.app/api/faucet`.
3. On **Perp Strike Markets**, compare live **pm-AMM YES** odds against live **Perp Fair Phi(d2)** odds, pick an amount, and click **1-Tap Buy YES**, **1-Tap Buy NO**, or **1-Tap Deposit LP**. Watch your confirmed Solana Devnet tx appear immediately in the **Live Devnet Tx Tape** with a clickable Solscan link.
4. Switch to **Multi-Outcome Coherence Keeper** to inspect the live `sum P_i` drift on `SOL Price Band Dec 19` and execute a **1-Tap Rebalance** or **Full 3-Leg Coherence Basket**.
5. Switch to **Why pm-AMM? (LVR & Dynamic Curve)** and scrub the time-decay slider to compare live Dynamic `pm-AMM` LVR against Uniswap CPMM and Hanson LMSR.

---

## Screenshots

| Perp Strike Markets & 1-Tap Desk (Light) | Multi-Outcome Coherence Keeper (Dark) |
| --- | --- |
| ![markets light](./docs/screenshots/01-markets-light.png) | ![coherence dark](./docs/screenshots/02-coherence-dark.png) |

| Why pm-AMM? Dynamic Curve & LVR Workbench | Launch Perp-Anchored Strike Market |
| --- | --- |
| ![curve workbench](./docs/screenshots/03-curve-workbench.png) | ![market launcher](./docs/screenshots/04-launcher.png) |

---

## Repository Structure & Local Development

```text
strikecurve-solana/
├── web/                       # React 19 + TypeScript + Vite live terminal (GitHub Pages)
│   ├── DESIGN.md              # Verified 18/18 WCAG AA Light/Dark design tokens
│   └── src/
│       ├── lib/quantEngine.ts # Black-Scholes Phi(d2), 3-band partition, coherence & LVR math
│       ├── lib/perpFeeds.ts   # Live Hyperliquid perp mark/funding/vol feed + CoinGecko fallback
│       ├── lib/burner.ts      # Predict Devnet auto-funded burner wallet kit
│       ├── lib/pm-amm-helpers.ts # Exact accrual-aware quoteSwap() and batched fetchMarkets()
│       └── components/        # CoherenceDesk, CurveWorkbench, MarketLauncher
├── scripts/
│   ├── seed-devnet.cjs        # Full Devnet deployment & live market seeding script
│   ├── complete-seed.cjs      # Idempotent BTC/ETH market + live trade & LP seeder
│   └── test-quant.mjs         # Unit tests for digital probabilities, band sum=1, coherence edge
└── deployment.json            # Live Devnet PDAs, market IDs, and tx signatures
```

```bash
# Run pure quantitative engine tests
node scripts/test-quant.mjs

# Run web terminal locally against Solana Devnet
cd web
npm install
npm run dev
```

