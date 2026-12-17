# Capstone demo script (5 minutes)

One chained conversation over WhatsApp, following the handbook's suggested flow. Each
step shows several features at once. Do the setup checklist the day before.

## Setup checklist

- [ ] MySQL running: `sudo /usr/local/mysql/support-files/mysql.server start`
- [ ] `.env` has MySQL, `OPENAI_API_KEY`, `EMAIL_USER` and a Gmail **app password**
- [ ] `npm run embed` done (or at least `--city Pasadena` and `--city Irvine`)
- [ ] `npm run rag-index -- --market 'Pasadena,Irvine,San Diego'` done
- [ ] WhatsApp linked: `openclaw channels status` shows WhatsApp connected
- [ ] `npm test` passes; screen share shows WhatsApp Web (or your phone) next to the terminal
- [ ] A recipient address you control for the email step

## Live (5:00)

**1. Mixed intent (~90 s).** Send:
> Find me affordable homes in Pasadena and tell me whether prices are rising.

Point out the two sections in one reply (Listings and Market update). The orchestrator ran
`propertySearchAgent` and `marketStatsAgent` in parallel. Optionally show
`npm run agent -- --plan '<same message>'` in the terminal to show the routing.

**2. Multi-turn refinement (~60 s).** Send:
> Only 3 bedrooms under $1.2M there

"there" resolves to Pasadena from session memory.

**3. Semantic search + recommendation (~60 s).** Send:
> charming craftsman with mountain views and character

then:
> show me more like the first one

The second message uses the remembered results, scores similar homes, and checks each
price against recent sold comps ("in line with comps +2.1%").

**4. RAG question (~30 s).** Send:
> What's a list-to-close ratio?

The answer is grounded in the indexed glossary, with numbered sources.

**5. Email draft and approve (~60 s).** Send:
> Send a weekly market report for Pasadena to <your address>

Show the preview: "NOT SENT, waiting for your approval" with an approval code. Then send:
> approve d_… CODE

Show the "Sent … to …" confirmation and the email arriving in the inbox. Two steps by design.

## Backup video (record in advance)

- `docs/architecture.md` diagram walkthrough
- Recommendation scoring internals: `npm run recommend -- --json <id>` (score breakdown)
- Guardrail suite: `npx tsx --test test/week11.test.ts` (wrong code, double send, expiry,
  header injection, secret redaction, 50-row cap)
- The full demo flow above, in case WhatsApp linking fails live
