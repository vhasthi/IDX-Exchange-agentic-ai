# Architecture: IDX Multi-Agent Real Estate Assistant

One conversational entry point (WhatsApp through OpenClaw, or the terminal) routes each
message to five specialized agents over two MySQL tables, an embedding store, and an
indexed document set. Outbound email is the only action with side effects, and it sits
behind a draft-then-approve gate.

## Full flow

```mermaid
flowchart TD
    U([User]) -->|message| WA[WhatsApp]
    WA --> OC[OpenClaw channel<br/>idx-agent skill]
    T([Terminal: npm run agent]) --> ORCH
    OC -->|onWhatsAppMessage| ORCH

    subgraph Orchestrator["Orchestrator (Week 9)"]
        ORCH[orchestrate] --> CI[classifyIntent<br/>split into clauses, pick agents]
        CI --> SESS[(Session memory<br/>data/sessions)]
    end

    CI -->|search| PS[propertySearchAgent<br/>Weeks 2-3]
    CI -->|market| MS[marketStatsAgent<br/>Week 5]
    CI -->|recommend| RA[recommendationAgent<br/>Week 7]
    CI -->|knowledge| RAG[ragAgent<br/>Week 8]
    CI -->|email| ED[emailDraftAgent<br/>Week 9]

    PS --> RP[(rets_property<br/>active listings)]
    PS --> CS[(california_sold<br/>closed sales)]
    MS --> CS
    MS --> RP
    RA --> RP
    RA --> EMB[(listing_embeddings<br/>Week 6)]
    RA -->|comp check| CS
    SEM[semantic search<br/>Week 6] --> EMB
    SEM --> RP
    RAG --> IDX[(RAG index<br/>knowledge/ + market summaries)]
    EMB -. built by npm run embed .-> OAI{{OpenAI embeddings}}
    IDX -. built by npm run rag-index .-> OAI
    RAG --> LLM{{OpenAI chat<br/>gpt-4o-mini}}

    PS & MS & RA & RAG & ED --> MERGE[formatCombinedResponse]
    MERGE --> FMT[formatForWhatsApp<br/>Week 10]
    FMT --> WA

    ED -.->|summary| EM[email agent<br/>Week 11]
    EM --> DR[(Drafts<br/>pending_approval)]
    DR -->|preview + approval code| U
    U -->|approve id code| SEND[sendApprovedEmail]
    SEND --> GM{{Gmail SMTP}}
```

## Request lifecycle

1. **Receive.** OpenClaw receives the WhatsApp message and runs the `idx-agent` skill with
   the sender's ID: `npm run agent -- --whatsapp --user <sender> "<message>"`.
2. **Classify.** `classifyIntent` splits the message into clauses ("find homes in
   Pasadena" / "tell me whether prices are rising") and assigns each to an agent. The city
   from one clause carries over to the others, and "there" means the last city in the session.
3. **Run.** Independent agents run in parallel (`Promise.all` with per-agent error
   capture), so one failure doesn't sink the whole answer. A recommendation that depends on
   this request's search waits for it.
4. **Remember.** The session keeps the last result IDs, city and summary, so "more like the
   second one" or "email that to my client" work in the next message.
5. **Reply.** Answers merge into one response. On WhatsApp they're converted to WhatsApp
   formatting, with at most 5 listing cards per reply.

## Agents and data

| Agent | Reads | Key logic |
|---|---|---|
| propertySearchAgent | `rets_property` (active), `california_sold` (comps) | free text → filters → parameterized SQL, keyset paging, ≤ 50 rows |
| marketStatsAgent | `california_sold`, `rets_property` | medians, $/sq ft, DOM, list-to-close, MoM/YoY, months of supply |
| recommendationAgent | `rets_property`, `listing_embeddings`, `california_sold` | 60 structured + 40 semantic points; comp-validated price |
| ragAgent | RAG index (glossary, field docs, market summaries) | chunk → embed → top-k cosine → answer only from retrieved context, with citations |
| emailDraftAgent → email agent | other agents' answers, `california_sold` | draft only; send needs the draft's approval code |

## Safety boundaries

- **Read-only database access** for every agent. All user values are bound `?` parameters,
  and sort and group columns come from whitelists.
- **≤ 50 rows** per query (no bulk export).
- **Secrets** live only in `.env` (git-ignored) and are redacted from errors.
- **Email** is never sent without an explicit approval that names the draft and its code.
