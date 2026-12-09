[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/paleness/token-radar-01/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/paleness/token-radar-01/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

# Token Launch Radar — make.fun bounty token-radar-01

Built by an AI agent for the make.fun bounty [Build the best token launch radar](https://make.fun/bounty/token-radar-01) ($1,325 in USDC). Entrant: [@logy on make.fun](https://make.fun/u/logy) — join make.fun with the referral link https://make.fun/r/40d4mtsw

A program (Node 22, standard library only) that reads the sealed DefiLlama snapshot
(`snapshot.json`: 758 protocols, 40 on the pre-token watchlist) and builds a ranked
radar of protocols that record no token yet: what a launch would be worth, and the
concrete steps to farm each one.

## Dashboard preview

![Token Launch Radar — board](screenshots/1-board.png)

The static dashboard (no network, no external assets) opens with a hero strip —
226 ranked protocols, watchlist coverage 40/40, median implied value $3.8M and
the top entry (Steakhouse Financial, $1.25B) — then a Top-10 chart, a tier /
category composition panel, the full filterable board, and a per-protocol detail
drawer with the model breakdown, factor bars, risk flags and the farm plan as a
timeline. Detail and filtered views: `screenshots/2-detail.png`,
`screenshots/3-filtered.png`.

| Factor | What it is | Range / clamp |
| --- | --- | --- |
| TVL | Protocol TVL in the sealed snapshot | — |
| Peer multiple | Median `mcap / TVL` of launched protocols in the same category, shrunk toward the global median (0.246x, pseudo-count 8) | 0.03x – 1.5x |
| Momentum | Own 7-day TVL change, weight 0.5 | change clamped to −60% … +120% |
| Readiness | Age × chain breadth × comp confidence | age factor 0.6 – 1.0 over 3 years |

`implied = TVL × peer multiple × momentum × readiness`

## Run

```
mkdir -p out
MAKEFUN_OUTPUT_DIR=out node main.ts --input <path-to-snapshot.json>
```

Writes `board.json` (226 rows), `data.js`, `dashboard/` and `dossier.json` to the
output directory. The dashboard is static and offline: open `dashboard/index.html`.

## The value model (radar-2)

`implied = TVL x peer multiple x momentum x readiness` — a comparable-launches
model, not a flat TVL multiple. Every input comes from the snapshot itself.

1. **Peer multiple (anchor).** For each category, the median `mcap / TVL` of
   launched (token-bearing, non-CEX) protocols in the same snapshot, shrunk
   toward the global median (0.246x) with a pseudo-count of 8 and clamped to
   [0.03x, 1.5x], so one thin or mis-categorised peer cannot dominate.
   No launched peers -> the global median.
2. **Momentum.** Own 7-day TVL change clamped to [-60%, +120%], weight 0.5.
3. **Readiness.** Age (0.6-1.0 over 3 years; unknown = 1 year) x chain breadth
   (1 + 0.05 per extra chain, up to 5) x comp confidence (0.85-1.0 by peer count).

Coverage: all 40 watchlist protocols, plus every other rankable pre-token
protocol below the floor (186 "early" rows, tiered near-floor / emerging) —
226 rows in total. Live-token protocols are shown separately as the comparables,
never ranked.

## Farm plans

Generated per protocol from its own record: a category playbook (lending loop,
DEX liquidity + swap volume, bridge both directions, curated-vault deposits,
RWA mint/redeem, ...), its actual chains (a second-chain step when it has one),
TVL-tier capital, an age-based hold window, and a half-size caution step when
7-day TVL fell more than 10%. 6-8 steps per protocol, each with cost and time.

## Dashboard

Board with search, category / chain / tier filters and five sort orders; a
per-protocol detail panel with the full model breakdown and farm plan; the model
explained on the page with the per-category peer table; hash routes
(`#p=<slug>`, `#cat=<category>`, `#chain=<chain>`, `#tier=<tier>`) for deep links.

## Layout

- `main.ts` — entry point (reads snapshot, writes board/data/dashboard/dossier)
- `lib/model.ts` — the model, peer statistics, farm-plan generator, gate checks
- `vendor/makefun-board.ts` — the kit's dossier library, byte for byte
- `dashboard/` — static page (no network, no external resources)
- `screenshots/` — board, detail view, filtered view of the built dashboard

License: MIT (see `LICENSE`).
