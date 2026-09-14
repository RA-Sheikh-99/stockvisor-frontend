# Recommendation System — Implementation Plan

## 1. Goal

Add a stock recommendation feature alongside the Portfolio Insights card that
suggests **what to research next** based on two inputs:

- **Portfolio composition** — sector gaps, concentration flags, and
  performance attribution from the existing insights pipeline.
- **Market context** — analyst recommendations (Finnhub), trending symbols
  (`GET /stocks/popular-symbols`), and sector sentiment (Hugging Face).

Locked decisions: **blended philosophy** (mostly diversifiers + one
momentum/discovery pick), **broad market scan** universe, **LLM explanations
from v1**.

## 2. Positioning (non-negotiable)

Everything is framed as **"research suggestions"**, never instructions:

- Every surface carries "Not financial advice".
- Every pick shows machine-readable **reason codes** rendered as human chips,
  so a beginner learns *why* rather than blindly follows.
- No imperative language anywhere ("Buy", "You should") — use "Consider
  researching", "Worth a look".
- This keeps the feature an educational screener, not a robo-advisor.

## 3. Recommendation dimensions (the "why" taxonomy)

| Dimension | Trigger (portfolio composition) | Market context used |
|---|---|---|
| **Fill the gaps** | Sector weight ≈ 0% in a major sector (e.g. no Healthcare) | Analyst recs + sentiment for that sector's candidates |
| **Trim concentration** | Position ≥ 25% or sector ≥ 40% (reuse insights flags) | Lower-volatility / different-sector anchors |
| **Analyst-backed / momentum** | Discovery slot, always present | Finnhub `buy + strongBuy` ratio + popular-symbols overlap |
| **Discovery wild-card** | Highest composite outside the other slots | Full blended score |
| **Watchlist, unheld** | Favorited but not held (strongest personal signal) | Surfaced as a bonus row, not a scored slot |

## 4. Candidate universe (broad market scan)

A live symbol universe with sector metadata, sourced from the **Nasdaq
screener** (`api.nasdaq.com/api/screener/stocks` with `download=true`, paged)
— the same host already called for popular-symbols, so headers, timeout, and
fallback patterns transfer directly. Verified live 2026-09-14: HTTP 200,
~7,015 rows, ~2.2 MB, ~1.2s in a single call with `symbol, name, sector,
volume, marketCap` fields. Caveats confirmed by probing, handle in code:

- `sortColumn=volume&sortOrder=DESC` is **ignored** (rows come back
  alphabetical) — sort by volume client-side; `volume` may be a
  comma-formatted string, parse defensively.
- Raw top-by-volume is penny-stock-heavy (e.g. TRUG, SURG) — always combine
  with the market-cap filter for quality.
- Junk rows exist: warrants (`AACIW`), SPAC units, `marketCap: 0`, empty
  `sector` — exclude names containing "Warrant", require non-empty sector.

- Cache the universe **24h** server-side (in-memory `_cache` following the
  existing `popular_symbols` pattern; graduate to a table if it outgrows
  memory).
- Filter at scan time: market cap > $2B, common stock only, US listing →
  roughly 1,500–2,000 candidates.
- Per-candidate yFinance enrichment is infeasible at this scale: candidate
  data comes from **screener fields + Finnhub analyst calls for the shortlist
  only**.
- Permanent fallback: a small static sector list (in the style of
  `heatmap.py`'s `MARKET_SECTORS`) so the endpoint never 500s when the
  screener is unreachable. Serve stale cache with a `stale: true` flag when
  the cache is older than 24h and refresh fails.

## 5. Scoring engine (`app/services/recommender.py`, pure + deterministic)

### 5.1 Pipeline (per request, worst case)

1. Load universe from 24h cache (miss → fetch screener → fallback to static
   list, flag `stale`/`source` accordingly).
2. Compute gap sectors from `compute_portfolio_insights()` output (reuse the
   existing function — do not recompute weights).
3. **Cheap pre-filter in Python**: exclude held symbols; bucket by sector;
   keep top ~30 by market cap per needed bucket (≈ 100-symbol shortlist).
4. **Enrich shortlist only**: Finnhub analyst recs with **1h per-symbol
   cache** (this is the rate-limit hotspot: ~100 calls worst-case cold,
   ~0 warm), popular-symbols rank, sector-sentiment mapping.
5. Score 0–100 with fixed weights:
   - **Gap fit (40%)** — candidate's sector weight inverted (0% sector =
     full points).
   - **Analyst score (25%)** — `(strongBuy×2 + buy − sell − strongSell×2)`
     normalized. Requires refactoring the inline Finnhub call in
     `app/routes/stocks.py` into a shared helper first.
   - **Trend score (15%)** — position in popular-symbols ranking, if present.
   - **Sentiment (10%)** — existing HF sector-sentiment mapping per
     candidate sector.
   - **Penalties** — exclude held symbols entirely; down-rank candidates in
     already-overweight sectors and with negative analyst skew.
6. Fill the 5 fixed slots (see §5.2), then **one LLM call** for all
   explanations (see §7).
7. Cache the final response per user **1h or until holdings change** (hash of
   holding symbols + quantities as part of the cache key).

### 5.2 Fixed slots (blended philosophy, transparent in UI)

| Slot | Count | Rule |
|---|---|---|
| Diversify (gap-fillers) | 3 | Highest scorers in the three most-underweight sectors |
| Soother | 1 | Different sector from top holding, calmer analyst profile |
| Momentum | 1 | Top analyst + trending overlap |
| Discovery | 2 | Highest composites outside the other slots |

Slot labels render verbatim in the UI ("To diversify", "To balance",
"Momentum idea", "Discovery") so the blend is transparent. A **max-2-picks
per sector** cap applies across all slots so one high-scoring sector can't
take its gap slot plus every open-ended slot.

### 5.3 Latency expectations

- Warm (caches hot): ~200ms, no network.
- Cold (universe + enrichment miss): ~10–30s estimated — **not yet measured
  live** (no authenticated live call made during build; Phase 4 cache is in
  place: per-user 1h TTL keyed on holdings hash, verified by
  `test_recommendations_route.py`). Measure before tuning.
- The frontend must therefore show a real skeleton state and fetch on
  card-mount only, plus refetch on the existing `insightsVersion` signal.
- First cost lever if cold loads hurt: shrink shortlist (top 15/sector).
  Second lever: pre-warm enrichment on a schedule instead of per request.

## 6. API contract

**`GET /portfolio/recommendations`** — authenticated (`get_current_user`),
camelCase like the rest of the portfolio schemas:

```json
{
  "asOf": "2026-09-14T12:00:00Z",
  "stale": false,
  "gapSectors": ["Healthcare"],
  "picks": [
    {
      "symbol": "JNJ",
      "name": "Johnson & Johnson",
      "sector": "Healthcare",
      "price": 162.4,
      "score": 82,
      "slot": "diversify",
      "reasons": ["fills-healthcare-gap", "analyst-backed"],
      "analyst": {"buy": 12, "strongBuy": 8, "hold": 5, "sell": 0, "strongSell": 0},
      "explanation": "One-sentence beginner-friendly LLM text, or null on fallback."
    }
  ]
}
```

- `explanation` is nullable: the frontend falls back to reason-chip copy, so
  the card never breaks on LLM weirdness.
- Reason codes stay machine-readable in the API; human copy lives in the
  frontend (keeps the backend locale-free).

## 7. LLM explanation layer (v1, single call)

Reuse the `portfolio_narrative.py` infrastructure (HF router client,
`LLM_MODEL`, `HF_TOKEN`):

- One chat call per recommendations fetch covering **all picks** (not one
  call per pick — ~5× cheaper).
- Prompt receives: picks + scores + reason codes + the insights JSON.
- Instructs: beginner-friendly, one sentence per pick, grounded strictly in
  provided numbers, no buy/sell language, ends with "Not financial advice".
- Requests a **JSON object keyed by symbol** (`{"JNJ": "..."}`); backend
  validates keys ⊆ pick symbols and drops anything else.
- Empty portfolio → canned message, no LLM call (same rule as the narrative).
- LLM failure → `explanation: null` per pick, HTTP still 200 (recommendations
  themselves are deterministic and must not 502 on LLM trouble).

## 8. Frontend (side-by-side with Insights)

Recommendations render **beside the Insights card on the Portfolio page**:
a responsive grid puts Insights on the left (narrower, 3/5 width on large
screens) and Recommendations on the right (2/5), stacking vertically on
small screens. Data loading follows the same rules: fetch on mount only,
refetch on the existing `insightsVersion` signal (holdings change), never on
a timer. A page-wide UI restyle remains explicitly deferred — this grid fits
into the current layout.

Tab contents (`PortfolioRecommendations.jsx`):

- Card listing the picks: symbol, price, score bar, slot label, reason chips
  ("Fills Healthcare gap", "Analyst-backed", "Trending"), expandable "why"
  line with the actual numbers.
- Explanation sentence under each pick with a small "AI" tag (or reason copy
  when `explanation` is null).
- "Research" button per pick → existing stock search/quote flow (no new
  detail UI).
- Per-pick dismiss persisted to localStorage.
- Diversified-portfolio fallback: "no strong gaps — discovery picks below".
- Skeleton loading state for cold loads; error + retry matching the insights
  card.
- Tutorial entry `portfolioRecommendations` in `DEFAULT_TUTORIALS`;
  `onOpenTutorial` prop wired like `PortfolioInsights`.
- Refetch on `insightsVersion` (holdings change), never on a timer.

## 9. Testing

### Backend (mocked screener + Finnhub + LLM)

- Gap detection: synthetic concentrated portfolio → correct gap sectors.
- Held-symbol exclusion: no pick duplicates a holding.
- Slot-filling with thin data (e.g. one-sector universe still fills 5 slots
  or degrades explicitly).
- LLM-malformed-JSON fallback: `explanation: null`, HTTP 200.
- Universe-fetch failure: static fallback serves, `stale` flag correct.

### Frontend smoke (`portfolioRecommendations.smoke.test.jsx`)

- Renders slots, chips, and explanations from mocked payload.
- `explanation: null` falls back to reason copy.
- Dismiss removes a pick; empty/diversified state renders.

## 10. Risks and mitigations

| Risk | Mitigation |
|---|---|
| Finnhub rate limits on enrichment | 1h per-symbol cache, shortlist cap, enrich shortlist only |
| Nasdaq screener flakiness/schema drift | Static fallback list, `stale` flag, mocked-payload tests |
| Cold-load latency (10–30s) | Skeleton UI, per-user 1h cache keyed on holdings hash, shortlist shrink lever |
| Beginners over-trusting scores | Reason chips, slot labels, disclaimers, no imperative language |
| LLM inventing numbers | Single grounded call, key-validated JSON merge, null-fallback |

## 11. Build phases

Each phase is independently mergeable with its own exit criteria. Backend
first (Phases 0–4), frontend once the contract is stable (Phase 5), hardening
last (Phase 6).

### Phase 0 — Foundations: shared analyst helper + schemas (no behavior change)

- Extract the inline Finnhub recommendation call in `app/routes/stocks.py`
  into `app/services/market_data.py::get_analyst_recommendations(symbol)`
  with a 1h per-symbol in-memory cache; existing route behavior unchanged.
- Add Pydantic schemas for the recommendations contract (`AnalystSnapshot`,
  `RecommendationPick`, `RecommendationsOut`) in
  `app/schemas/portfolio.py` (or a new `app/schemas/recommendations.py` if
  the file gets unwieldy).
- Tests: existing `/stocks/recommendations` tests still pass; helper returns
  cached object on second call (mock `httpx`).
- Exit: `git diff` shows pure refactor + new schemas; full backend suite
  green.

### Phase 1 — Universe + gaps (diagnostics, no LLM, no endpoint)

- New `app/services/universe.py`: `fetch_universe()` (Nasdaq screener,
  browser headers, 30s timeout), `parse_volume()` (comma-formatted strings),
  client-side volume sort, junk filters (drop "Warrant" names, require
  non-empty sector, `marketCap > $2B`), 24h `_cache` entry, static
  `FALLBACK_UNIVERSE` sector list, `stale: true` when serving expired cache.
- New `app/services/recommender.py::detect_gaps(insights)` returning ordered
  underweight sectors from `compute_portfolio_insights()` output (sectors at
  0% first, then smallest weights; cap at 3).
- Tests (mocked HTTP): alphabetical screener payload → volume-sorted;
  penny-stock top rows filtered by mcap rule; warrants/empty-sector dropped;
  fetch failure → static fallback with `stale=True`; synthetic concentrated
  portfolio → correct gap order.
- Exit: universe + gaps unit-tested in isolation; nothing user-facing yet.

### Phase 2 — Scoring engine + rules-only endpoint

- `recommender.py::score_candidates()` implementing the §5 weights
  (gap 40 / analyst 25 / trend 15 / sentiment 10 + penalties), shortlist
  pre-filter (top ~30 mcap per needed bucket), 5-slot fill with thin-data
  degradation (document the degrade order: discovery absorbs empty slots
  first, momentum second, gap slots never empty while any sector data
  exists).
- `GET /portfolio/recommendations` in a new `app/routes/recommendations.py`
  (registered in `app/main.py`): auth, insights reuse, enrichment with 1h
  per-symbol analyst cache, `explanation: null` for every pick (LLM comes in
  Phase 3 — prove determinism first).
- Tests: held-symbol exclusion, per-dimension cap, thin-universe degrade,
  response matches §6 contract, Finnhub failure degrades scores (no 500).
- Exit: endpoint demoable via curl with `explanation: null` throughout.

### Phase 3 — Single-call LLM merge

- `app/services/recommendation_narrative.py` (or extend
  `portfolio_narrative.py`): prompt from §7, symbol-keyed JSON response,
  key validation (keys ⊆ pick symbols), per-pick `explanation: null`
  fallback, empty-portfolio canned message with no call, HTTP still 200 on
  LLM failure.
- Wire into the Phase 2 route behind the same enrichment path.
- Tests (mocked client): valid JSON merges; malformed JSON → all null, 200;
  extra keys dropped; empty portfolio → no client constructed.
- Exit: curl shows explanations on warm cache; all failure modes return 200.

### Phase 4 — Per-user cache + cold-load tuning

- Response cache keyed on `(user_id, holdings_hash)` with 1h TTL, invalidated
  by any holdings change; measure warm vs cold latency and record in this
  file (§5.3).
- Apply tuning levers only if measured cold > 15s: shortlist 30 → 15/sector,
  then pre-warm job — in that order, re-measuring each time.
- Tests: second identical request hits cache (mock call counts); holdings
  change busts it.
- Exit: documented p50 warm/cold numbers; no tuning without measurements.

### Phase 5 — Frontend tab

- New `src/components/PortfolioRecommendations.jsx` as a separate Portfolio
  page tab after Insights, per §8 (slots, chips, score bars, AI-tagged
  explanations with reason-copy fallback, Research buttons, localStorage
  dismiss, diversified fallback, skeleton, error + retry, `portfolioInsights`-style
  `onOpenTutorial` wiring with new `portfolioRecommendations` tutorial
  entry).
- Tab wiring in `src/pages/Portfolio.jsx` reusing `insightsVersion`;
  page-wide restyle explicitly out of scope.
- Tests: new `portfolioRecommendations.smoke.test.jsx` per §9; full frontend
  suite + ESLint clean.
- Exit: tab live, all frontend tests green.

### Phase 6 — Hardening

- Golden-file grounding eval: fixed insights + picks fixtures → assert
  explanations contain no numbers absent from the input (regex number-extraction
  check, runnable offline against recorded LLM outputs).
- Re-check risk table (§10) item by item against the built behavior.
- Update `STOCKVISOR_CODEBASE_GUIDE.md` (§5.5, §6, §8, §9) the way the
  insights feature was documented.
- Exit: eval green, guide updated, Phase 4 latency numbers final.
