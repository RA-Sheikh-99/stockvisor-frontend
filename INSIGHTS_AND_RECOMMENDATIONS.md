# Insights & Recommendations — How They Work

## 0. Plain-English summary (for demos and status updates)

**What we built:** two additions to the Portfolio page that turn raw
holdings into guidance a beginner can act on.

**1. Portfolio Insights — "What does my portfolio look like right now?"**
It reads the user's holdings and computes three things automatically: how
spread out the money is (a 0–100 diversification score), which single stock
or sector dominates, and which holdings are actually driving the gains or
losses. No AI involved — it's deterministic math, so the numbers are always
right and instant.

**2. Recommendations — "What should I look into next?"** It scans ~2,000
real stocks from the market, filters out the ones the user already owns, and
scores the rest on how well they fill the gaps in *this specific* portfolio,
plus analyst sentiment and what's currently trending. It returns up to 7
picks in fixed roles — diversifiers, a balancer, a momentum idea, and
discovery names — each labelled with *why* it was suggested, so it teaches
rather than tells.

**3. AI summary — "Explain it to me like I'm new."** A language model
translates both of the above into four short plain-English sections. It can
only quote numbers the system already computed — it has no ability to invent
figures — and everything carries a "not financial advice" disclaimer. If the
AI ever fails, the numbers and picks still work fine on their own.

**Why it's built this way:** the expensive, verifiable logic (math,
scoring, market data) is separated from the AI explanation layer. That means
results are testable, costs stay low through aggressive caching, and no AI
failure can ever show a user a wrong number.

**The one-liner for "why not just ask ChatGPT?":** *ChatGPT doesn't know the
user's holdings, can't pull live market data, and happily invents numbers —
our system grounds every sentence in computed data it can't make up.*

---

## 1. Big picture

```
Holdings (DB) ──▶ _enrich (live yFinance prices) ──▶ compute_portfolio_insights()
        │                                                        │
        │                                                        ▼
        │                                              GET /portfolio/insights
        │                                              (PortfolioInsights card)
        │
        ├──▶ detect_gaps() ──▶ universe (Nasdaq screener, cached)
        │         │                       │
        │         ▼                       ▼
        │      shortlist ──▶ enrich (Finnhub + sentiment + trend)
        │         │                       │
        │         ▼                       ▼
        │      score ──▶ fill_slots ──▶ GET /portfolio/recommendations
        │                                  (Recommendations card)
        │
        └──▶ narrative endpoint ──▶ insights + top picks ──▶ LLM ──▶ 4-section
            explanation (InsightsNarrative card, foldable)
```

Two design principles run through everything:

1. **Deterministic core, LLM garnish.** All numbers come from pure, tested
   Python. The LLM only *explains* precomputed numbers and can never change
   them — if it fails, the numbers still render.
2. **Never invent, never instruct.** Prompts forbid fabricated figures and
   buy/sell language; every surface carries "Not financial advice".

---

## 2. Insights system (rule-based)

### 2.1 Enrichment

`app/routes/portfolio.py::_enrich()` attaches live data to each stored
holding: current price, day change, day-change %, and resolved company name
via `yfinance`. All downstream math uses **current value**
(`quantity × currentPrice`), not invested cost — so a winner that outgrows
everything else correctly shows up as concentration.

### 2.2 The math (`app/services/portfolio_insights.py`)

**Weights.** Each holding's share of total current value, as a percentage.

**Concentration.**

| Metric | Formula | Meaning |
|---|---|---|
| Max position | largest weight | single-stock dominance; warn ≥ 25%, high ≥ 35% |
| HHI | Σ (fractional weight²) | standard concentration index; squaring punishes big positions disproportionately |
| Diversification score | `(1 − HHI) × 100`, rounded | 0 = one holding owns everything; →100 as holdings spread evenly |
| Effective N | `1 / HHI` | "behaves like this many equal positions" |

Worked examples: 1 holding → 0; 2 equal → 50; 3 equal → 67; 10 equal → 90.

**Bands** (shown on the tile, legend, and tutorial): 0–39 Concentrated,
40–69 Moderate, 70–100 Diversified.

**Sectors.** Holdings grouped by `sector` (blank → `Other`, which is never
treated as a gap). Tilt flagged at warn ≥ 40%, high ≥ 50%.

**Attribution.**

- Per-holding invested, current value, P&L, P&L%, daily P&L.
- Top-3 drivers with contribution share of `|total P&L|` (absolute value, so
  shares stay meaningful when total P&L is negative).
- Winners/losers by $ and by %; positions under **$50 invested** are excluded
  from %-rankings so dust can't dominate ("+100% on $1").
- Portfolio totals: invested, value, P&L, P&L%, daily P&L, day %.

**Empty portfolios** return `empty: true` with zeroed metrics; the frontend
shows an unlock prompt instead of numbers.

### 2.3 Endpoint

`GET /portfolio/insights` (`app/routes/portfolio.py`, JWT auth) enriches the
user's holdings, runs `compute_portfolio_insights()`, and returns
`PortfolioInsightsOut` (camelCase). No LLM, no extra network beyond the
enrichment quotes.

---

## 3. Candidate universe (market scan)

`app/services/universe.py` fetches the **Nasdaq screener** bulk export
(`api.nasdaq.com/api/screener/stocks?download=true`, browser headers).
Verified live: HTTP 200, ~7,000 rows, ~2.2 MB, ~1.2 s per call.

Proven quirks handled in code (do not "fix" these away — they're server
behavior):

- `sortColumn=volume` is **ignored** (rows arrive alphabetical) → ranking is
  client-side; `volume` arrives comma-formatted → parsed defensively.
- Raw top-by-volume is penny-stock-heavy → always combined with the
  market-cap filter.
- Junk rows (warrants, units, zero mcap, empty sector) are dropped.

**Sector normalization** (`SECTOR_ALIASES`) maps screener vocabulary to the
canonical yFinance names holdings use — without this, gap matching silently
fails across the two systems:

| Screener | Canonical |
|---|---|
| Finance | Financial Services |
| Health Care | Healthcare |
| Consumer Discretionary | Consumer Cyclical |
| Consumer Staples | Consumer Defensive |
| Telecommunications | Communication Services |
| Technology / Energy / Industrials / Utilities / Basic Materials / Real Estate | identity |
| (empty) / Miscellaneous | dropped |

**Filters:** market cap > $2B, valid symbol characters, non-empty normalized
sector → ~2,100 candidates. **Cache:** 24h in-memory; on refresh failure the
old cache serves with `stale: true`; with no cache, a 16-symbol static
fallback serves stale. **Never raises** for network/payload problems.

---

## 4. Scoring engine (`app/services/recommender.py`)

### 4.1 Gap detection

`detect_gaps(insights)` returns up to 3 most-underweight sectors: 0%-weight
major sectors first (canonical `MAJOR_SECTORS` order), then smallest nonzero
weights ascending. `Other` is never a gap.

### 4.2 Shortlist

`build_shortlist()` excludes held symbols, keeps top-30 by market cap per
gap-sector bucket plus top-30 overall (for momentum/discovery) — roughly a
100-symbol working set from ~2,100 candidates. Pure Python, no network.

### 4.3 Scoring (0–100)

| Signal | Weight | Source |
|---|---|---|
| Gap fit | 40 | `1 − sector_weight/100` (0%-held sector = full points) |
| Analyst | 25 | `(2·strongBuy + buy − sell − 2·strongSell) / (2·total)`, missing data → 0.4 |
| Trend | 15 | dollar-volume rank within top 50 (`1 − rank/50`), absent → 0 |
| Sentiment | 10 | HF sector sentiment 0–1, default 0.5 |

Weights sum to 90, scaled ×100/90. **Penalties:** −10 for overweight sectors
(≥40%), −10 for negative analyst skew (sells > buys), floored at 0.

**Reason codes** (machine-readable; human copy lives in the frontend):
`fills-{sector}-gap`, `analyst-backed` (score ≥ 0.6), `trending`.

### 4.4 Slot filling (up to 7 picks)

In order, never duplicating a symbol: 3× diversify (top scorer in each of
the first 3 gap sectors) → soother (best scorer outside the top-held sector)
→ momentum (best analyst among trending, else best analyst overall) → 2×
discovery (best remaining). A **max-2-picks-per-sector** cap stops a dominant
sector from sweeping its gap slot plus every open slot. Thin pools degrade
to fewer picks; **the slot label records why a pick was taken**, so skipped
slots can't mislabel a pick.

### 4.5 Endpoint

`GET /portfolio/recommendations` (`app/routes/recommendations.py`, JWT
auth): enriches max 40 shortlist symbols (Finnhub, 8-wide semaphore),
sentiment for gap + top sectors only (≤4 HF calls), trend ranks by dollar
volume, then scores, slots, and explains. See §6 for the LLM step.

---

## 5. Cache layers (4)

| Layer | TTL | Key | On miss/failure |
|---|---|---|---|
| Universe (screener) | 24h | single | old cache stale → static fallback stale |
| Analyst snapshots | 1h | symbol | per-symbol `None` → neutral score, no 500 |
| Sector sentiment | 1h | sector | 0.5 neutral, never raises |
| Recommendation response | 1h | `(user_id, sha1(symbols+quantities))` | recompute; any trade busts it |

---

## 6. LLM layer

Model/key come from config: `LLM_MODEL`
(`meta-llama/Llama-3.1-8B-Instruct:novita`), `LLM_BASE_URL` (HF router),
`HF_TOKEN` as the API key placeholder.

### 6.1 Portfolio narrative (`portfolio_narrative.py`)

One chat call over a **pre-digested user message** — the model never sees
raw floats or codes:

- Money pre-formatted (`$882,260.00`), percents to 1dp.
- Every symbol line carries its sector (`C (Financial Services)`), so the
  model can't guess sectors.
- Suggestions rendered as plain English with analyst lean digested to words
  (`analysts lean strongly positive (17 for, 1 against)`), slot codes
  translated (`diversifier filling a sector gap`, `balance pick`,
  `momentum idea`, `discovery pick`).

System prompt demands 4 Markdown sections with `### N.` headings and
`**bold**` figures, exact band matching (73 = Diversified, never Moderate),
mandatory loser quoting, no sector guessing, no "slot" jargon, no raw-count
reciting, no buy/sell language, ending "Not financial advice". Empty
portfolio → canned message, no call. Any failure → HTTP 502 with a clean
message (the card shows Retry).

### 6.2 Per-pick explanations (`recommendation_narrative.py`)

One call for all picks; model returns symbol-keyed JSON (code-fence
tolerant). Backend keeps only in-scope, non-empty values; anything else →
`explanation: null` with HTTP still 200 (recommendations are deterministic
and must not fail on LLM trouble).

### 6.3 Grounding eval

`tests/test_recommendation_eval.py` + golden fixtures assert every money
amount, percent, score, and ticker in recorded outputs already exists in the
input (value-normalized, years excluded). Add fixture cases alongside any
prompt edit.

---

## 7. Frontend (`src/pages/Portfolio.jsx` + components)

Layout: responsive grid — **Insights left (3/5)**, **Recommendations right
(2/5)**, stacked on small screens; **AI summary full-width below**.
`items-stretch` + `h-full` equalize columns; the pick list scrolls inside a
460px cap; Insights content distributes with `justify-evenly`. Both refresh
on mount and on the shared `insightsVersion` counter (bumped on
add/sell/remove/refresh) — never on timers.

- **`PortfolioInsights.jsx`** — deterministic only (stable height by
  construction): score tile with band + range legend, position/sector tiles
  with badges, drivers, watch list, skeleton/empty/error states.
- **`PortfolioRecommendations.jsx`** — slot labels, score bars, reason chips
  (codes → copy, `fills-x-gap` prettified), AI explanation with reason-copy
  fallback, dismiss → `localStorage` (`sv_dismissed_recs`, cleared by refresh).
- **`InsightsNarrative.jsx`** — open by default, smooth grid-rows fold with
  chevron; Markdown renderer: numbered-badge headings (matches `### N.`,
  `N.`, or bare titles), colored figures (rose losses, emerald gains, sky
  neutral, `tabular-nums`), lone-number line cleanup, italic disclaimer
  block. Resets (staying open) on holdings change.
- Tutorials: `portfolioInsights`, `portfolioRecommendations`,
  `insightsNarrative` keys in `DEFAULT_TUTORIALS`.

---

## 8. Failure-mode guarantees

| Failure | Behavior |
|---|---|
| Screener down, warm cache | stale universe, `stale: true` |
| Screener down, cold | 16-symbol static fallback, `stale: true` |
| Finnhub down/empty per symbol | that candidate scores neutral/penalized, rest unaffected |
| HF sentiment down | 0.5 neutral for those sectors |
| LLM narrative down | 502 → card Retry (numbers untouched) |
| LLM explanations down/malformed | `explanation: null` per pick, HTTP 200 |
| Empty portfolio | insights `empty: true`; narrative canned, no LLM call |
| Thin universe (fallback − holdings) | fewer picks, correct slot labels |

## 9. Known limitations & tuning levers

- Scores use **current value**, so rallies concentrate you — by design, but
  worth remembering when a warning appears after gains.
- Insights are **correlation-blind**: 10 tech stocks can score well while
  moving together — the sector tile is the counterweight.
- Cold recommendations latency is estimated (10–30s), not yet measured
  live. Levers in order: shortlist 30 → 15/sector, then scheduled
  pre-warming. Measure before touching.
- `MAX_ANALYST_ENRICH` (40) bounds Finnhub cost per cold request; slot
  counts in `fill_slots` bound pick count (currently 7).
