---
name: rag
description: "Answer questions about real estate terms (DOM, list-to-close ratio, comps, escrow, cap rate), MLS field definitions (what a column means, which columns are in california_sold or rets_property) and saved market summaries, grounded in indexed source documents with citations. Use for 'what does X mean' or 'what columns are in Y'. For live numbers use market-stats; for listings use mls-search."
metadata: { "openclaw": { "emoji": "📚", "requires": { "bins": ["node", "npm"], "env": ["OPENAI_API_KEY"] } } }
---

# RAG Assistant

Retrieves the most relevant passages from the project's indexed documents (real estate
glossary, california_sold RESO field definitions, rets_property schema reference, and
any saved Week 5 market summaries) and answers from those passages only, citing them.
The project lives two folders up from this skill; credentials come from its `.env`.

## Ask a question

Pass the user's question as-is:

```bash
npm --prefix {baseDir}/../.. run --silent rag -- --json "What does DOM mean?"
```

Optional flags: `--top 1-12` (passages retrieved, default 4), `--min-score 0-1`.

## Output (`--json`)

- `answer`: the grounded answer, with citations like [1].
- `grounded`: false when no passage was relevant; the answer then says it couldn't find it.
- `sources[]`: `source` (document title), `path`, `chunk` (the passage), `score`.
- `markdown`: ready-to-show answer plus the source list.

## Rules

- Show the answer with its sources; don't add facts that aren't in the answer.
- If `grounded` is false, say the documents don't cover it. Don't answer from memory.
- For current market numbers ("median price in Irvine"), use market-stats instead;
  market summaries here are snapshots from when the index was built.
- `Error:` saying there is no index means `npm run rag-index` hasn't been run: tell the
  user to run it (it calls the OpenAI API). Don't run it yourself.
