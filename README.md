# Solana Narrative Radar

**Where is money rotating inside the Solana ecosystem?**

Solana Narrative Radar is a static, single-page web app that turns live
CoinGecko market data into a *narrative rotation board* for the Solana
ecosystem. Instead of watching 6,000+ Solana tokens one by one, traders,
creators and the merely curious can see at a glance which stories — DeFi,
memecoins, DePIN, AI, gaming, liquid staking, infrastructure — are heating up,
which are cooling off, how much risk appetite the ecosystem has right now, and
which individual tokens are moving most.

**Live demo:** https://fanchengzhi286-eng.github.io/solana-narrative-radar/ · **Repository:** https://github.com/fanchengzhi286-eng/solana-narrative-radar

## What it shows

- **Risk gauge (0–100)** — a single risk-on/risk-off reading computed from
  rotation breadth: half the score is the share of narratives accelerating,
  half is the share of active market cap sitting in narratives that are green
  today.
- **Narrative rotation board** — for each narrative: token count, market cap,
  share of the *active* market cap, market-cap-weighted 24h and 7d
  performance, a 7-day sparkline, a **vs SOL** relative-strength column
  (the narrative's 24h change minus SOL's 24h change, in percentage
  points), and a **rotation signal** (24h move minus the average daily
  pace of the last 7 days: positive = capital rotating *in*, negative =
  rotating *out*). A 24h/7d toggle re-sorts the board and the movers by
  the selected window.
- **Rotation over time** — a 7-day momentum chart (indexed to 100) for the
  top narratives, built from CoinGecko daily price history of each
  narrative's five largest constituents.
- **The radar read** — rule-based plain-language commentary generated from
  the data (no LLM): the gauge verdict with its rationale, rotation flowing
  into/out of specific narratives with their standout tokens, the week's
  leader/laggard, which narrative most outperformed and most underperformed
  SOL itself, top movers, and honest caveats when a narrative is thin.
- **Demo mode** — with no API key configured, the app does not dead-end on
  a setup page: it loads `demo-data.json`, a recorded snapshot of real
  CoinGecko/GeckoTerminal responses, renders the full board from it, and
  badges itself "Recorded snapshot" with the capture time. The Solana RPC
  panel still reads the chain live in demo mode.
- **Solana chain pulse** — SOL price/changes/market cap/volume, SOL's share
  of the tracked set, ecosystem totals, plus an **on-chain pulse** of
  trending Solana DEX pools from GeckoTerminal.
- **Solana network — live on-chain** — the chain itself, read directly from
  the public Solana mainnet JSON-RPC (no intermediary API, no key): the
  current slot, the current epoch with a progress bar through it, live
  transactions-per-second with a short trend sparkline, and — when the RPC
  answers quickly — the active validator count and total stake securing
  the network.
- **Cross-check panel** — CoinGecko's official category totals (e.g. Solana
  Meme, DePIN, AI Agents) next to this board's Solana-only reading, so the
  curated mapping can be sanity-checked against the source's own taxonomy.
- **Trending in the ecosystem** — CoinGecko's global trending searches,
  filtered to tokens tracked on this board.
- **Top movers** — gainers/losers across the ecosystem (cash-like assets
  excluded).

No build step, no framework, no backend, no external CSS/JS dependencies:
open `index.html` and it runs.

## The "Other" problem — and the cash bucket

In v1, a single residual "Other" bucket held ~85% of the tracked market cap,
because CoinGecko's `solana-ecosystem` category is dominated by stablecoins
(USDT, USDC), wrapped assets (WBTC, cbBTC) and tokenized funds/stocks
(BUIDL, xStocks). That made the rotation board nearly meaningless.

V2 fixes this with methodology, not cosmetics:

- Stablecoins, wrapped/bridged assets and tokenized real-world assets now
  live in a dedicated **"Cash, Wrapped & Tokenized"** bucket (118 of the top
  250 tokens, 84.6% of tracked market cap). It is displayed as context —
  it anchors the ecosystem's liquidity — but it is **excluded from the
  rotation signal, the rankings, the movers and the risk gauge**, because a
  stablecoin moving +0.01% says nothing about risk appetite.
- The curated narrative mapping covers exactly the **top 250** tokens —
  and the app now fetches exactly that universe (pages deduplicated by id
  and capped at 250), so every number on the page and in this README
  describes the same set of tokens.

A judge-audit pass then fixed a second, subtler version of the same
problem: **SOL itself was sitting inside "Infrastructure"**, where at
~61% of the non-cash market cap it made that one bucket ~75% of the board
and every share meaningless. SOL is now the **reference asset**: it keeps
its own panel, it is excluded from narrative shares and the rotation
ranking, and instead every narrative is measured *against* it — the
board's **vs SOL** column and a commentary line name the narrative that
most outperformed and most underperformed simply holding SOL. With cash
and SOL held out, named narratives cover **94.7% of the remaining
"active" market cap** ($20.4B of $345.9B tracked); the residual "Other"
is 12 tokens, $1.07B, 5.3% of active cap.

That residual is deliberately not zero. CoinGecko's `solana-ecosystem`
tag also includes bridged and multichain listings. Multichain protocols
whose tokens genuinely trade on Solana (Aave, PancakeSwap, Chainlink…)
stay in their functional narrative, flagged as multichain listings in
`narratives.js`. But tokens that are the **native asset of another chain**
and appear only via a bridged listing — Injective (INJ), Starknet (STRK),
Rootstock (RIF), ~$0.82B combined — are classified as **Other**, with the
reason recorded in `narratives.js` (`MOVED_TO_OTHER`): calling INJ a
Solana-infrastructure token would be a category error, and the board
would rather show an honest "Other" than a laundered narrative.

## Setup

You need a CoinGecko API key (a free Demo key works; an Analyst/Pro key gives
higher limits).

```bash
# 1. Copy the example config and paste your key into it
cp config.example.js config.js
#    edit config.js -> COINGECKO_API_KEY: "CG-..."

# 2. Serve the folder (any static server) — or just open index.html
python3 -m http.server 8000
#    visit http://localhost:8000
```

Notes:

- `config.js` is listed in `.gitignore` (as is `.env`) — **never commit a real
  key**. Leaked keys in a public repo also violate the hackathon rules.
- Demo keys: set `COINGECKO_API_PLAN: "demo"` in `config.js`; the app then
  uses `https://api.coingecko.com/api/v3` with the `x-cg-demo-api-key` header.
  Pro/Analyst keys (default) use `https://pro-api.coingecko.com/api/v3` with
  `x-cg-pro-api-key`.
- If no key is configured, the page does not break and does not dead-end:
  it loads **`demo-data.json`**, a recorded snapshot of real API responses
  (markets, categories, trending, momentum price history, GeckoTerminal
  pools — captured from the live API on 2026-12-05), renders the full
  board from it, and badges the page "Recorded snapshot — <capture time> ·
  add a CoinGecko API key for live data". The Solana network panel still
  reads mainnet live in this mode. Only if the snapshot file itself is
  missing does the page fall back to a setup notice explaining how to add
  a key. (To refresh the snapshot, re-capture the same endpoints with a
  valid key and replace the file — it contains no credentials.)
- `.env.example` mirrors the same two settings (`COINGECKO_API_KEY`,
  `COINGECKO_API_PLAN`) in .env form for reference; the app itself reads
  `config.js`, since a static page has no server-side environment.
- GeckoTerminal needs no key; if it is unreachable, the on-chain pulse
  section simply stays hidden and everything else still works.
- The Solana network panel needs no key either — it talks to the public
  Solana JSON-RPC. If that endpoint is unreachable, the panel shows a
  "network data unavailable" note and the rest of the page is unaffected;
  it also keeps working in the no-key setup state above.

## How CoinGecko API is used

CoinGecko is the project's **core market-data source**; every price and
market number on the page comes from it (directly, or via its on-chain
sibling GeckoTerminal). The live network stats are the exception — they
come straight from the Solana blockchain's own JSON-RPC (next section).
All calls are made from the browser — the API allows CORS, including the
`x-cg-pro-api-key` header.

| Endpoint | Use |
|---|---|
| `GET /coins/markets?category=solana-ecosystem&per_page=100&page=1..3&price_change_percentage=24h,7d&sparkline=true` | The Solana-ecosystem tokens by market cap, deduplicated by coin id and capped at exactly the **top 250** — the size of the curated mapping — with price, market cap, volume, 24h/7d % changes and 7d hourly sparklines. Feeds the rotation board, narrative sparklines, movers, gauge and commentary. SOL's own row doubles as the Solana panel and the vs-SOL benchmark. (Pages are fetched at a consistent `per_page=100`: mixing page sizes corrupts CoinGecko's pagination offsets and duplicates ranks.) |
| `GET /coins/categories` | CoinGecko's official category market caps and 24h changes (Solana Meme, DePIN, AI, AI Agents, Liquid Staking, DeFi, Gaming, Oracles) for the cross-check panel. |
| `GET /search/trending` | Globally trending searches, filtered client-side to tokens in the tracked ecosystem set. |
| `GET /coins/{id}/market_chart?days=7&interval=daily` | Daily price history for the five largest constituents of each of the top-5 narratives (up to 25 sequential calls); aggregated (market-cap weighted, indexed to 100) into the 7-day momentum chart. |
| GeckoTerminal `GET /networks/solana/trending_pools` | Trending Solana DEX pools (name, 24h volume, transactions, 24h change) for the on-chain pulse. No key required. |
| Solana JSON-RPC `getEpochInfo` | Current slot, epoch, and slot position within the epoch (rendered as an epoch progress bar) for the live network panel. Public endpoint `https://api.mainnet-beta.solana.com`, no key required. |
| Solana JSON-RPC `getRecentPerformanceSamples` | Per-minute transaction counts converted to live TPS (average of the most recent samples), plus a 12-sample TPS trend sparkline. |
| Solana JSON-RPC `getVoteAccounts` | Active validator count and total activated stake (SOL) securing the network. Best-effort: raced against a short timeout and omitted if the public RPC answers slowly. |

Aggregation, the rotation signal, the risk gauge and the commentary are
computed client-side from these responses (`logic.js` — pure functions,
unit-testable in Node; `node logic.test.js` runs the test suite).

**Demo mode:** when no key is configured, the same payloads are served
from `demo-data.json` instead — a recorded snapshot of the live endpoints
above (markets, categories, trending, momentum history and GeckoTerminal
pools), captured 2026-12-05. The page badges itself as a recorded
snapshot; the Solana JSON-RPC panel is *not* part of the snapshot and
still reads the chain live.

### Methodology

- **Classification**: the markets feed exposes the `solana-ecosystem`
  category but no sub-sector per token, so membership is a curated mapping
  in `narratives.js`, keyed by CoinGecko coin `id` and built from each
  project's own description. The mapping file documents the bucket rules,
  including the cash-bucket exclusion.
- **Weighting**: narrative performance is the market-cap-weighted average of
  member tokens' % changes, so a $2M token moving +300% cannot swamp SOL.
- **Rotation signal** = weighted 24h change − (weighted 7d change ÷ 7): today
  vs. the week's average daily pace.
- **Risk gauge** = ½ × (share of named narratives with a positive signal) +
  ½ × (share of active market cap in narratives green today), scaled 0–100.
  Bands: ≥65 Risk-On, ≥52 Leaning Risk-On, ≥42 Mixed, ≥28 Leaning Risk-Off,
  below that Risk-Off.
- **Shares** for narratives are computed against the *active* market cap
  (total − cash bucket − SOL), and both exclusions are always disclosed on
  the page and in the commentary — they are stated methodology choices,
  not hidden ones.
- **SOL is the benchmark, not a contestant**: SOL is excluded from the
  board's shares and ranking, and each narrative carries a **vs SOL**
  relative-strength reading (its 24h change minus SOL's 24h change, in
  percentage points) in the table and in the commentary. Without this,
  "Infrastructure" (with SOL inside) was ~75% of active cap and the board
  mostly measured SOL twice.
- **Bridged / multichain honesty**: CoinGecko's category tag includes
  bridged and multichain listings. Multichain protocols with a genuine
  Solana presence stay in their functional narrative (flagged in
  `narratives.js`); tokens that are another chain's *native* asset
  (Injective, Starknet, Rootstock's RIF) are classified as "Other", with
  the reason recorded next to the mapping.
- **Universe**: exactly the top 250 tokens by market cap — the same set
  the curated mapping covers — deduplicated by coin id, so no unmapped
  tail can leak into "Other" and contradict the coverage numbers.

Attribution: the page footer carries "Data powered by CoinGecko API" with a
link to [coingecko.com](https://www.coingecko.com), credits
[GeckoTerminal](https://www.geckoterminal.com) for pool data, and names the
Solana mainnet JSON-RPC as the source of the live network stats.

## How Solana is used

The product is entirely *about* the Solana ecosystem — and it also reads
the Solana blockchain directly:

- **Live on-chain network data**: the "Solana network — live on-chain"
  panel queries the public Solana mainnet JSON-RPC
  (`api.mainnet-beta.solana.com`) from the browser — current slot, epoch
  and progress through the epoch, live TPS from recent performance
  samples, and validator count / total stake. This is the chain's own
  state, not a third-party market feed: the same page that tracks
  Solana's markets also shows the network itself producing blocks.
- **The universe is Solana**: every token analysed belongs to CoinGecko's
  `solana-ecosystem` category — tokens issued on, bridged to, or primarily
  traded within Solana.
- **SOL is the base asset and the benchmark**: the chain-pulse panel leads
  the page, SOL's share of the tracked set is reported, and SOL is held
  out of the narrative board as the reference asset — every narrative
  carries a "vs SOL" relative-strength reading in the table, and the
  commentary names which narrative most beat and most lagged simply
  holding SOL. SOL is the tide all Solana narratives float on; the board
  measures who is swimming faster than it.
- **The narratives are Solana's narratives**: Jupiter/Raydium/Kamino DeFi,
  the Pump.fun memecoin economy, Jito/Marinade liquid staking, Render/Grass/
  Helium DePIN — the board answers a Solana-specific question: *where,
  inside this one ecosystem, is attention and capital moving next?*
- **On-chain DEX layer**: the GeckoTerminal panel surfaces live Solana DEX
  pool activity — the ecosystem's speculative front line — alongside the
  market-data view, complementing the raw network stats from the RPC.
- The intended audience is the Solana community (Superteam), and the project
  is submitted to the Superteam × CoinGecko "Long Tail" hackathon,
  Analytics/Data & Media track.

## Project structure

```
index.html          page markup + styles (dependency-free, hand-rolled SVG charts)
app.js              CoinGecko/GeckoTerminal/Solana-RPC fetching + rendering (live + demo modes)
logic.js            pure aggregation / signal / gauge / commentary (Node-testable)
logic.test.js       test suite for logic.js — run: node logic.test.js
narratives.js       narrative definitions, curated token mapping, cash bucket, SOL reference, category watchlist
demo-data.json      recorded snapshot of real API responses for no-key demo mode (no credentials)
config.example.js   template for the API-key config (copy to config.js)
.env.example        the same two settings in .env form (reference; the app reads config.js)
config.js           your real key — gitignored, never commit
```

## Screenshots

Re-shot 5 Dec 2026 from the fixed build (post judge-audit fix pass:
unified top-250 universe, SOL as benchmark with the vs-SOL column, demo
snapshot mode, wider momentum sample, gauge layout fix). Rendered in
demo-snapshot mode from the bundled `demo-data.json` — real recorded
CoinGecko / GeckoTerminal data, no key involved — in a real Chromium
render. Screenshots 02 and 03 are composed crops: two regions of the
same render joined vertically (hero + momentum chart; network panel +
categories/DEX pulse), so each fits one image. The Solana RPC panel shows
its graceful "unavailable" fallback in these renders because the capture
environment cannot reach the public RPC endpoint — the panel reads live
mainnet data in a normal browser (verified separately: epoch 1105,
~1,199 TPS).

| View | Screenshot |
|---|---|
| Hero, chain pulse, risk gauge & rotation board (desktop) | ![Hero and rotation board](screenshots/01-hero-board.png) |
| 7-day momentum chart & risk gauge (desktop) | ![Momentum chart and risk gauge](screenshots/02-momentum-gauge.png) |
| Solana Network Live & on-chain DEX pulse (desktop) | ![Network live and on-chain pulse](screenshots/03-network-onchain.png) |
| Hero & rotation board (mobile, 390px) | ![Mobile hero and board](screenshots/04-mobile.png) |

## Status

Built for the Superteam × CoinGecko "Long Tail" hackathon (submission
deadline 15 Dec 2026, 23:59 UTC). Verified end-to-end against the live
CoinGecko API and GeckoTerminal; the Solana RPC panel targets the public
mainnet endpoint (CORS-enabled, no key) and degrades gracefully if it is
unreachable — live RPC values were verified separately against mainnet
(epoch 1105, ~1,199 TPS at capture time). A judge-audit fix pass followed:
the tracked universe was unified to exactly the top 250 (with a literal
`.env.example` added), SOL was moved out of the board into a benchmark
role with a vs-SOL relative-strength column and commentary, other-chain
native tokens were de-listed to "Other" with reasons, a no-key demo mode
(recorded snapshot) replaced the dead-end setup notice, the momentum
chart's sample was widened from 2 to 5 constituents per narrative, the
risk gauge's label layout was fixed at extreme scores, and a Node test
suite for `logic.js` was added. Screenshots were re-shot from the fixed
build afterwards (see above). Public GitHub publishing is done — the
repository is live at
https://github.com/fanchengzhi286-eng/solana-narrative-radar — and so is
the live demo, served from GitHub Pages at
https://fanchengzhi286-eng.github.io/solana-narrative-radar/. Still to
do: the demo video and the final submission, due by Dec 16, 07:59
Beijing time.

Nothing in this app is financial advice.
