# IDX Exchange Agent

AI Agentic Engineer Intern project (Summer 2026): a natural-language and semantic property search and market statistics agent over MLS data, served through OpenClaw.

## Setup

1. Import the MLS dumps into a local MySQL database named `idx_exchange` (tables `rets_property` and `california_sold`). The `.sql` files are **not** in this repo.
2. Copy `.env.example` to `.env` and fill in your MySQL credentials.
3. Install dependencies:

   ```bash
   npm install
   ```

## Usage

Search from the terminal:

```bash
npm run search -- '3-bedroom condos in Irvine under $1.5M with a pool'
npm run search -- 'what did homes in Irvine sell for in the last 6 months'
npm run search -- --json --sort price_desc --limit 5 'condos in Irvine'
npm run search -- --cursor <nextCursor> 'condos in Irvine'   # next page
```

Ask market questions (Week 5):

```bash
npm run market -- 'Is now a good time to buy in San Diego?'
npm run market -- 'What is the average price per sq ft in Pasadena?'
npm run market -- 'median condo prices in Irvine by zip over the last 6 months'
npm run market -- --json --city Pasadena --group-by type
```

Semantic search (Week 6). Add `OPENAI_API_KEY` to `.env`, embed the listings once, then search by meaning:

```bash
npm run embed -- --limit 200        # try it on 200 listings first
npm run embed                       # all active listings (re-runs only embed new/changed ones)
npm run semantic -- 'charming craftsman with mountain views and character'
npm run semantic -- --top 10 'bright modern home with an open floor plan in Irvine under $2M'
```

Search flags: `--json`, `--sold` / `--active` / `--both`, `--sort price_asc|price_desc|newest|sqft_desc`,
`--limit 1-50`, `--page N`, `--cursor TOKEN`, `--months 1-60`, `--sql`.

Recommendations (Week 7): homes like one you like, each price checked against recent sold comps:

```bash
npm run recommend -- 1190390523
npm run recommend -- --json --top 10 1190390523
```

Knowledge questions (Week 8). Build the index once, then ask:

```bash
npm run rag-index -- --market 'San Diego,Pasadena'   # glossary + field docs + Week 5 market summaries
npm run rag -- 'What does DOM mean?'
npm run rag -- 'What columns are in california_sold?'
npm run rag -- 'What is a list-to-close ratio?'
```

One entry point for everything (Weeks 9–10). `--user` keeps follow-ups in the same conversation:

```bash
npm run agent -- 'Find me affordable homes in Pasadena and tell me whether prices are rising.'
npm run agent -- --user client42 'show me more like the first one'
npm run agent -- --plan 'condos in Irvine and draft an email to Sarah'      # routing only
npm run agent -- --whatsapp --user +15551234567 '3-bed homes in Irvine'    # reply as WhatsApp text
```

Email with approval (Week 11). Drafting never sends; sending needs the draft's approval code:

```bash
npm run email -- report --city Pasadena --to client@example.com   # draft the weekly market report
npm run email -- list                                             # drafts waiting for approval
npm run email -- send d_0123456789ab K7M2QX                       # send, after reviewing the preview
npm run email -- discard d_0123456789ab
```

Run tests and the type check:

```bash
npm test
npm run typecheck
```

## Layout

| Path | Purpose |
|---|---|
| `src/skills/propertySearch/parsePropertyQuery.ts` | Week 2: free-text query → structured filters |
| `src/skills/propertySearch/searchProperties.ts` | Week 3: filters → parameterized, paginated SQL against active `rets_property` listings |
| `src/skills/propertySearch/soldComps.ts` | Week 3: sold comps from `california_sold` |
| `src/skills/propertySearch/pagination.ts` | Week 3: sort whitelist and keyset (cursor) pagination |
| `src/skills/propertySearch/formatCards.ts` | Week 3: rows → property cards (structured fields + markdown) and comp stats |
| `src/skills/propertySearch/index.ts` | Week 3: skill entry point; routes a question to active, sold, or both |
| `src/skills/marketStats/marketSql.ts` | Week 5: parameterized market SQL (grouped averages, price lists for medians, active inventory) |
| `src/skills/marketStats/stats.ts` | Week 5: medians, MoM / YoY trends, months of supply, buyer's / seller's market read |
| `src/skills/marketStats/index.ts` | Week 5: skill entry point; question → scope → stats → markdown answer |
| `src/skills/semanticSearch/embeddings.ts` | Week 6: listing text, OpenAI embeddings (batched), float32 storage, cosine similarity |
| `src/skills/semanticSearch/store.ts` | Week 6: `listing_embeddings` table and incremental indexing of active listings |
| `src/skills/semanticSearch/index.ts` | Week 6: hybrid search: structured filters, then ranking by cosine similarity |
| `src/skills/recommendations/scoring.ts` | Week 7: hybrid score: 60 structured points (price, beds, city, sq ft) + 40 semantic |
| `src/skills/recommendations/comps.ts` | Week 7: price check against recent `california_sold` comps |
| `src/skills/recommendations/index.ts` | Week 7: skill entry point; target listing → top similar active listings with comp checks |
| `src/skills/rag/chunk.ts`, `store.ts`, `index.ts` | Week 8: chunking, the embedded document index, retrieval and grounded answers |
| `knowledge/` | Week 8: RAG sources (glossary, `california_sold` fields, `rets_property` schema) |
| `src/skills/orchestrator/classifyIntent.ts` | Week 9: splits a question into clauses and picks an agent per clause |
| `src/skills/orchestrator/index.ts` | Week 9: `orchestrate()`: runs agents in parallel and merges answers |
| `src/skills/orchestrator/session.ts` | Week 9: per-user memory (last results, city, summary) for follow-ups |
| `src/skills/orchestrator/emailDraft.ts` | Week 9: `emailDraftAgent`: client email text from other agents' answers |
| `src/skills/orchestrator/liveAgents.ts` | Week 9: the real agent registry (MySQL + OpenAI) |
| `src/skills/whatsapp/index.ts` | Week 10: `onWhatsAppMessage()` and `formatForWhatsApp()` |
| `src/skills/email/index.ts` | Week 11: draft store, `draftEmail()` and `sendApprovedEmail()` (approval gate) |
| `src/skills/email/guardrails.ts` | Week 11: secret redaction, 50-row cap, recipient/subject checks |
| `src/skills/email/marketReport.ts` | Week 11: weekly market report template from `california_sold` |
| `src/skills/email/transport.ts` | Week 11: Gmail transport (nodemailer), used only by `send` |
| `skills/idx-agent/SKILL.md` | OpenClaw skill: the single entry point (orchestrator, WhatsApp replies) |
| `skills/mls-search/SKILL.md` | OpenClaw skill: property search |
| `skills/market-stats/SKILL.md` | OpenClaw skill: market statistics |
| `skills/semantic-search/SKILL.md` | OpenClaw skill: semantic search |
| `skills/recommendations/SKILL.md` | OpenClaw skill: recommendations |
| `skills/rag/SKILL.md` | OpenClaw skill: knowledge questions |
| `skills/email-agent/SKILL.md` | OpenClaw skill: email drafts with approval |
| `docs/` | Week 12: architecture diagram, schema annotations, demo script, reflection |
| `src/tools/getCurrentTime.ts` | Handbook basic tool example |
| `src/db.ts` | MySQL connection pool from `.env` |
| `src/cli.ts` | Command-line entry point for trying searches |
| `src/marketCli.ts` | Command-line entry point for market questions |
| `src/embedCli.ts`, `src/semanticCli.ts` | Command-line entry points for embedding listings and semantic search |
| `src/recommendCli.ts`, `src/ragCli.ts`, `src/ragIndexCli.ts` | Command-line entry points for recommendations and RAG |
| `src/agentCli.ts` | The single entry point: orchestrator (`--whatsapp` for WhatsApp replies) |
| `src/emailCli.ts` | Email agent: report, draft, list, show, send, discard |

## Filter → column mapping

| Intent | Column |
|---|---|
| city | `L_City` |
| max price | `L_SystemPrice` |
| min bedrooms | `L_Keyword2` |
| min bathrooms | `LM_Dec_3` |
| min sq ft | `LM_Int2_3` |
| property type | `L_Type_` |
| pool | `PoolPrivateYN` |
| view | `ViewYN` |

## OpenClaw

Point OpenClaw at this project's `skills/` folder in `~/.openclaw/openclaw.json`:

```json5
{ skills: { load: { extraDirs: ["~/Desktop/idx/skills"] } } }
```

The agent then runs `npm run agent -- --json "<question>"` (or `--whatsapp` on WhatsApp) for any question, and the
email skill for drafts and approved sends. The single-purpose skills (search, market, semantic, recommendations, RAG)
stay available for direct use.

WhatsApp: link the account once with `openclaw channels add --channel whatsapp` and
`openclaw channels login --channel whatsapp` (scan the QR code in WhatsApp → Linked Devices). OpenClaw then
passes each WhatsApp message to the `idx-agent` skill and sends its reply back.

## Week 3 notes

- Only `L_Status = 'Active'` listings are returned. Status, property type and every user value are bound `?` parameters;
  the handbook's `"Active"` breaks when MySQL runs with `ANSI_QUOTES`.
- Sort columns come from a fixed whitelist; `limit`/`page` are validated integers.
- Paging uses a cursor (`WHERE (price, id) > (last price, last id)`) instead of `OFFSET`, so later pages stay fast and
  ties on price never skip or repeat rows. One extra row is fetched to know whether there is a next page.
- Recommended indexes (ask before adding):
  `CREATE INDEX idx_active_city_price ON rets_property (L_Status, L_City, L_SystemPrice, L_ListingID);`
  `CREATE INDEX idx_sold_city_date ON california_sold (City, PropertyType, CloseDate);`

## Week 5 notes: Market Statistics Agent

- Metrics: average and median close price, average and median price per sq ft, average days on market,
  list-to-close ratio (close ÷ final list, and close ÷ original list), monthly trends with MoM and YoY changes,
  and active inventory (`rets_property`) vs sold volume (`california_sold`) as months of supply.
- Scope: city, ZIP (`PostalCode` / `L_Zip`), property type (`PropertySubType` / `L_Type_`), window of 1–60 months;
  group by city, ZIP, type or month. Group columns come from a whitelist; all values are bound parameters.
- The handbook's city summary query is `buildAggregateSql(scope, "city")`. MySQL has no `MEDIAN`, so medians are computed
  in TypeScript from a second, light query (group key, price, $/sqft).
- The handbook's pandas `pct_change` is `buildTrend()`, which matches months by calendar month, so a missing month gives
  no change instead of comparing against the wrong month.
- `CloseDate` is a `VARCHAR` (`YYYY-MM-DD`); months are `LEFT(CloseDate, 7)`. A few rows have future close dates
  (e.g. 2072), so the window also requires `CloseDate <= CURDATE()`.
- List-to-close averages skip implausible ratios (outside 0.5–2), which come from list prices entered off by 10×.
- The current sold data covers about March–September 2026, so YoY is empty until there is 13+ months of history, and the
  first and last months are partial. Months of supply uses the real span of close dates for the sales rate.
- Market read: under 3 months of supply = seller's market, over 6 = buyer's market, adjusted by list-to-close and the
  recent price and days-on-market trend. Without inventory data it only calls clear trends. It is informational, not advice.
- Recommended index (ask before adding): `CREATE INDEX idx_sold_city_zip_date ON california_sold (City, PostalCode, CloseDate);`

## Week 6 notes: Semantic search with embeddings

- Each active listing is turned into the handbook's text (type, city, beds, baths, sq ft, year, price, then `L_Remarks`)
  and embedded with `text-embedding-3-small`. Missing fields are skipped instead of printing `null` (the handbook's
  `f"{price:,}"` fails on a NULL price).
- Embeddings are stored once in a `listing_embeddings` table (`npm run embed` creates it) as float32 BLOBs, 6 KB per
  listing. Each row keeps a SHA-256 of the text, so re-running `npm run embed` only pays for new or changed listings.
  Requests are batched 100 texts at a time.
- Search is hybrid: hard facts in the query (city, max price, beds, baths, sq ft, type, pool, view) go through the same
  parser and parameterized `WHERE` as the keyword search, then the remaining listings are ranked by cosine similarity
  to the embedded query. Only the top results' full rows are loaded.
- Cosine similarity is computed in TypeScript with normalized vectors (one dot product per listing), instead of the
  handbook's per-row `sklearn` call, which is slow over thousands of listings.
- Cost: about $0.02 per million tokens; a listing is roughly 150–300 tokens, so embedding 10,000 listings costs
  around $0.05. Each search embeds only the query.
- Scores are only meaningful relative to each other within one search; OpenAI similarities for related text are
  often in the 0.3–0.6 range.
- `OPENAI_API_KEY` lives in `.env` (git-ignored). Never commit it.

## Week 7 notes: Recommendations

- Score = handbook model: price (20 / 12 / 5 within $50k / $150k / $300k), same beds (15), same city (15),
  sq ft (10 / 5 within 300 / 700), plus cosine similarity × 40 from the Week 6 embeddings.
- Missing values earn no points instead of crashing, and a negative cosine adds nothing. Without embeddings
  (`npm run embed` not run) scores are out of 60 and the output says so; no OpenAI call is made either way.
- Candidates are active listings in the same city or within $300k (the only ones that can earn city or price
  points), capped at 2,000, closest first.
- Comp check = handbook `validate_with_comps`: average close $/sq ft of residential sales in the same city,
  ±20% living area, last 6 months, × the listing's sq ft. Comps also match the property type, falling back to all
  types under 3 comps. Within ±5% of the comp price is "in line"; under 3 comps is "not enough comps" instead of a
  divide-by-zero.

## Week 10 notes: WhatsApp

- OpenClaw owns the WhatsApp connection; `onWhatsAppMessage()` turns one message into one reply.
- WhatsApp has no headings, `**bold**` or tables, so every answer is converted (`*bold*`, rows as `a · b`);
  listings use the handbook's emoji card, at most 5 per reply, and replies are capped at 3,500 characters.
- The sender's WhatsApp ID is the session user, so follow-ups ("more like the second one") work per person.
  Errors reply with a short apology and log only the error message, never the phone number or request.

## Week 11 notes: Email and safety guardrails

- Draft-then-approve: `draftEmail()` saves a draft (`data/drafts/`, git-ignored) with status `pending_approval`
  and a one-time 6-character approval code shown in the preview. `sendApprovedEmail()` needs the draft ID and
  that code; a draft sends at most once, expires after 72 hours, and a failed send stays pending.
- Guardrails in code: one validated recipient, no line breaks in the subject (no header injection), escaped HTML,
  secrets from `.env` redacted from every error, and every query capped at 50 rows. `test/week11.test.ts` is the
  guardrail suite.
- The approval code makes the approval refer to the exact draft that was previewed. When an AI agent runs the
  commands, the human check also depends on the agent following `skills/email-agent/SKILL.md` (send only when the
  user's own message contains the code). For a hard guarantee, configure OpenClaw to ask before running
  `npm run email -- send`.
- `EMAIL_PASSWORD` is a Gmail app password, not your Gmail password.

## Development note

This folder is on the Desktop, which macOS syncs to iCloud. New or changed files can take a minute or more to
load while iCloud processes them, which makes `npm test` slow. Moving the project to a folder outside Desktop and
Documents (for example `~/code/idx`) fixes it; update the `extraDirs` path in `~/.openclaw/openclaw.json` too.

