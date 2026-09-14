# StockVisor AI Agent — Implementation Plan

## 1. Goal

Add a tool-calling AI agent to StockVisor that can answer portfolio questions and do stock research, using StockVisor's own data and external market/news sources as tools. This is **additive**: the existing Hugging Face sector-sentiment cards and market alerts stay exactly as they are. The agent becomes a third capability living in the same sidebar, and the sidebar itself gets rebuilt so all three feel like one cohesive panel instead of three separate widgets.

Two capabilities in scope:

- **Portfolio Q&A** — "How exposed am I to tech?", "What drove my portfolio down this week?", "Am I overweight in any one stock?"
- **Stock research** — "Tell me about NVDA before I add it", "What's the risk profile of this ETF?", "Any recent news on TSLA?"

Both are served by the same agent — the difference is just which tools a given question pulls in.

---

## 2. What stays exactly as-is

Don't touch these — the new work sits alongside them:

| Piece | File(s) | Status |
|---|---|---|
| Sector sentiment cards | `app/routes/insights.py`, `Home.jsx` sentiment card, sidebar sentiment section | Unchanged |
| Market alerts feed | `app/routes/insights.py` (`/insights/alerts/`) | Unchanged |
| Hugging Face inference calls | wherever currently implemented in `insights.py` | Unchanged |
| Auth/JWT flow | `app/core/security.py`, `AuthContext.jsx` | Unchanged — agent reuses it |
| Axios client | `src/services/api.js` | Unchanged — agent reuses it |
| Portfolio/stocks/watchlist routes | `portfolio.py`, `stocks.py`, `watchlist.py` | Unchanged — agent calls their underlying logic as functions, not as new HTTP surface |

---

## 3. Backend architecture

### 3.1 New module layout

```
app/agent/
  __init__.py
  tools.py       # tool functions + JSON schemas
  loop.py        # tool-calling loop (ReAct-style)
  prompts.py     # system prompt
app/routes/
  agent.py       # POST /agent/chat
app/models/
  agent_conversation.py
app/schemas/
  agent.py       # request/response Pydantic models
```

### 3.2 Data model

New table, additive migration only:

**`agent_conversations`**
| column | type | notes |
|---|---|---|
| `id` | UUID/int PK | |
| `profile_id` | FK → `profiles.id` | one user can have many conversations |
| `messages` | JSON | array of `{role, content, tool_calls?}` — same shape as the LLM API's message format, so no translation layer needed |
| `created_at` | timestamp | |
| `updated_at` | timestamp | |

Reuses the JSON-column pattern already established by `threads.participating_users` / `posts.liked_user_ids` — consistent with existing denormalization choices, no new join tables.

### 3.3 The tool-calling loop

`app/agent/loop.py` implements a simple ReAct-style loop: send message history + tool schemas to the LLM → if it requests a tool call, execute the matching Python function → feed the result back → repeat until the LLM returns a final text answer. No framework (LangGraph/CrewAI) needed at this scale — 6–8 tools and no sub-agents don't justify the overhead.

```
User message
   → append to conversation history
   → call LLM with full history + tool schemas
   → LLM responds with either:
       a) final answer → return to user, save to agent_conversations
       b) tool_call(s) → execute tool(s) → append result(s) → loop again
   → cap at N iterations (e.g. 5) to avoid runaway loops
```

### 3.4 Tool library

Each tool = one Python function + one JSON schema describing it to the LLM. All wrap **existing service logic already used by `stocks.py` / `portfolio.py`** — not new business logic, and not HTTP calls to StockVisor's own API from within the backend.

| Tool | Wraps | Used for | Returns |
|---|---|---|---|
| `get_portfolio(user_id)` | `portfolio.py` holdings query | Portfolio Q&A | current holdings, quantities, cost basis |
| `get_portfolio_history(user_id)` | `portfolio.py` history query | Portfolio Q&A | value over time |
| `get_quote(symbol)` | yFinance call in `stocks.py` | Both | current price, day change |
| `search_stock(query)` | yFinance search in `stocks.py` | Research | matching symbols |
| `get_recommendations(symbol)` | Finnhub analyst data in `stocks.py` | Research | analyst buy/hold/sell breakdown |
| `get_news(symbol=None)` | Finnhub news in `stocks.py` | Research | recent headlines |
| `classify_risk(symbol_or_sector)` | new — adapted from ETF risk-classification methodology | Both | risk tier + rationale |

`classify_risk` is the one genuinely new piece of logic (versus a wrapper) — it's where the ETF risk-classification work carries over.

### 3.5 System prompt (`prompts.py`)

Scopes the agent strictly to StockVisor's domain:
- Only answer using tool results — never fabricate a number.
- If asked something no tool can answer, say so rather than guessing.
- Stay in the finance/portfolio/research domain — it's not a general chatbot.
- When portfolio data is involved, always call `get_portfolio` fresh rather than assuming prior state, since holdings can change between messages.

### 3.6 API contract

**`POST /agent/chat`**

Request:
```json
{
  "message": "How exposed am I to tech?",
  "conversation_id": "optional-existing-id"
}
```

Response:
```json
{
  "conversation_id": "abc123",
  "reply": "You're currently about 42% weighted toward tech...",
  "tools_used": ["get_portfolio", "get_quote"]
}
```

`tools_used` isn't just for debugging — the frontend surfaces it as small badges so the user can see the answer is grounded in real data (see §4.3).

---

## 4. Frontend architecture

### 4.1 Current state

The AI Insights sidebar today lives inline inside `Layout.jsx`: sentiment cards + alerts feed, opened via the floating AI button. No dedicated component file yet, no chat capability.

### 4.2 Target component structure

```
src/components/
  AIInsightsSidebar.jsx     # container — open/close state, theme, section layout
  SentimentSection.jsx      # existing sentiment cards, extracted as-is (no behavior change)
  AlertsSection.jsx         # existing alerts feed, extracted as-is (no behavior change)
  AgentChatSection.jsx      # new — chat input, message thread, tool-used badges
```

**Migration order matters here:**
1. Extract `SentimentSection.jsx` and `AlertsSection.jsx` out of `Layout.jsx` with zero behavior change — pure refactor, own small PR, easy to review.
2. Build `AIInsightsSidebar.jsx` as the new container that renders all three sections with shared layout/spacing.
3. Build `AgentChatSection.jsx` against the now-consistent shared styling.

Doing the refactor first means the new chat UI is built directly against the final shared design system, instead of being retrofitted to match two components later.

### 4.3 Sidebar layout (top to bottom)

1. **Header** — sidebar title, close button (existing)
2. **Sentiment** *(existing data/logic, restyled to match)* — collapsible, defaults to collapsed compact summary row (e.g. "Tech: Bullish · Energy: Neutral") since it's secondary once the agent chat is available
3. **Alerts** *(existing data/logic, restyled to match)* — collapsible, same default
4. **Ask the Agent** *(new)* — defaults to expanded, since it's the primary interaction
   - Message thread (scrollable), oldest to newest
   - Each agent reply shows small inline badges for `tools_used` (e.g. "Portfolio", "Quote", "Risk") — grounds the answer visually
   - Text input + send button at the bottom, pinned
   - Loading state while agent is "thinking" (skeleton/typing indicator, matching existing skeleton style used for sentiment cards)

### 4.4 Design requirements

- One shared visual language across all three sections: same card radius, spacing scale, typography, color tokens — this is the main fix, since sentiment/alerts currently have no shared system with anything new.
- Full dark mode support from day one via the existing `useTheme()` hook — not retrofitted after the fact.
- Accordion behavior for Sentiment/Alerts keeps total sidebar height reasonable once a chat thread is added.
- Empty/loading states match existing `/insights` skeleton patterns for visual consistency.

### 4.5 Data flow

```
AgentChatSection.jsx
  → user types message, hits send
  → POST /agent/chat via existing api.js Axios client (JWT auto-attached)
  → response appended to local message state
  → conversation_id stored (state or localStorage) so reopening sidebar resumes thread
  → GET history on mount if a conversation_id exists (needs a lightweight
    GET /agent/conversations/{id} endpoint — add if resuming threads is in scope for v1,
    otherwise defer and start fresh each session)
```

---

## 5. Build phases

| Phase | Scope | Outcome |
|---|---|---|
| 1 | Extract `SentimentSection.jsx` / `AlertsSection.jsx` from `Layout.jsx`, no behavior change | Refactor merged, zero risk |
| 2 | Backend: tool functions (`tools.py`) wrapping existing logic, unit-tested standalone (no LLM yet) | Tools verified correct in isolation |
| 3 | Backend: bare loop with 2 tools (`get_portfolio`, `get_quote`), `POST /agent/chat` working via curl/Postman | Portfolio Q&A demoable end-to-end |
| 4 | Backend: remaining tools (`search_stock`, `get_recommendations`, `get_news`, `classify_risk`) | Stock research unlocked |
| 5 | Backend: `agent_conversations` persistence + `conversation_id` handling | Multi-turn memory |
| 6 | Frontend: `AIInsightsSidebar.jsx` container + restyled Sentiment/Alerts sections | Combined shell in place |
| 7 | Frontend: `AgentChatSection.jsx` — chat UI, tool badges, loading states | Full sidebar live |
| 8 | Polish: dark mode pass, empty states, error handling (agent timeout, tool failure) | Ship-ready |

Each phase is independently mergeable and demoable — phase 3 alone is already a working portfolio Q&A agent, useful as an early checkpoint before the frontend work starts.

---

## 6. Testing

- **Tool functions**: unit tests in `tests/test_agent_tools.py` — mock yFinance/Finnhub responses, assert correct parsing (mirrors the style of `test_backend.py`)
- **Agent endpoint**: `tests/test_agent_api.py` — auth required, conversation persistence, malformed input handling
- **Frontend**: smoke test for `AgentChatSection.jsx` (renders, sends message, displays reply) following the existing `src/test/smoke/*.test.jsx` pattern
- **Manual**: a short fixed set of test questions per tool (e.g. one that should trigger `get_portfolio`, one that should trigger `classify_risk`) to sanity-check the LLM is picking the right tool before wider testing