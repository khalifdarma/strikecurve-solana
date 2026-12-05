# StrikeCurve Derivatives & pm-AMM Terminal Design System

## Visual Direction
- Quantitative derivatives & prediction-market desk aesthetic: crisp hairline grids, tabular monospace probability & price telemetry, zero neon gradients, zero synthetic stats, zero em dashes.

## Color Tokens (WCAG AA Verified >= 4.5:1)

### Light Theme (`[data-theme="light"]`)
- `--bg-canvas`: `#F4F6F8`
- `--bg-surface`: `#FFFFFF`
- `--bg-subtle`: `#EBF0F5`
- `--border-subtle`: `#D5DEE8`
- `--border-strong`: `#9FB0C4`
- `--text-primary`: `#0F172A`
- `--text-secondary`: `#334155`
- `--text-muted`: `#475569`
- `--accent`: `#0F4C81` (`#FFFFFF` text)
- `--accent-soft`: `#E0EFFB` (`#0F4C81` text)
- `--yes-bg`: `#E6F6EC`, `--yes-fg`: `#14532D`
- `--no-bg`: `#FEECEB`, `--no-fg`: `#991B1B`
- `--warn-bg`: `#FEF3C7`, `--warn-fg`: `#92400E`

### Dark Theme (`[data-theme="dark"]`)
- `--bg-canvas`: `#0B0F17`
- `--bg-surface`: `#121826`
- `--bg-subtle`: `#1B2436`
- `--border-subtle`: `#28354D`
- `--border-strong`: `#415374`
- `--text-primary`: `#F1F5F9`
- `--text-secondary`: `#CBD5E1`
- `--text-muted`: `#94A3B8`
- `--accent`: `#38BDF8` (`#082F49` text)
- `--accent-soft`: `#0E2942` (`#7DD3FC` text)
- `--yes-bg`: `#0F2D1E`, `--yes-fg`: `#86EFAC`
- `--no-bg`: `#3A151A`, `--no-fg`: `#FCA5A5`
- `--warn-bg`: `#362408`, `--warn-fg`: `#FCD34D`

## Typography & Breakpoints
- Display: `Space Grotesk` | Body: `Inter` | Numerals/Hashes: `JetBrains Mono` (`tabular-nums`)
- Desktop (`>= 1080px`): Live Perp Strip + 2-column Markets/Execution Desk + Interactive SVG Curve Workbench
- Tablet (`640px..1079px`): Stacked workspace, 2-col KPI strip
- Mobile (`< 640px`): Single column, `>= 44px` tap targets, scroll-safe tables, zero horizontal overflow

