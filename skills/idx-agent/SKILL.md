---
name: idx-agent
description: "The IDX Exchange real estate assistant: one entry point for any question about California homes. Finds listings ('3-bed homes in Irvine under $1.5M'), market trends and stats ('are prices rising in Pasadena?'), similar homes with comp-checked prices ('more like the first one'), real estate terms and MLS fields ('what does DOM mean?'), and client email drafts. Handles several at once: 'Find me affordable homes in Pasadena and tell me whether prices are rising.'"
metadata: { "openclaw": { "emoji": "🏠", "requires": { "bins": ["node", "npm"] } } }
---

# IDX Agent (orchestrator)

Routes each question to the right agents (property search, market stats,
recommendations, RAG knowledge, email draft), runs them in parallel when they don't
depend on each other, and returns one combined answer. The project lives two folders up
from this skill; credentials come from its `.env`.

## Ask

Pass the user's whole message as-is, and a stable ID for the user so follow-ups work:

```bash
npm --prefix {baseDir}/../.. run --silent agent -- --json --user "<user id>" "Find me affordable homes in Pasadena and tell me whether prices are rising."
```

Follow-ups with the same `--user` remember the last results and city: "show me more like
the second one", "what about prices there?", "email that to my client".

## Replying on WhatsApp

When the message came in on WhatsApp, use `--whatsapp` instead of `--json` and the
sender's WhatsApp ID as `--user`, then send the printed text back unchanged. It is
already formatted for WhatsApp (*bold*, emoji listing cards, at most 5 listings, no
tables), and on an error it prints a short apology instead of technical details:

```bash
npm --prefix {baseDir}/../.. run --silent agent -- --whatsapp --user "<sender id>" "<message>"
```

## Output (`--json`)

- `intent`: search, market, recommend, knowledge, email, mixed, or unknown.
- `tasks[]`: one per agent used: `agent`, `query` (the part of the question it
  handled), `city`, `status` (ok or error), `error`, `result` (that agent's full output).
- `response`: the combined markdown answer. Show this to the user.

## Rules

- Pass only the user's words; never SQL.
- Email drafts here are never sent. To email a real address, send a market report, or
  approve a draft ("approve d_… CODE"), use the email-agent skill instead.
- For descriptions of a home's style or feel ("charming craftsman with character"), use
  the semantic-search skill with the same `--user`; follow-ups then come back here.