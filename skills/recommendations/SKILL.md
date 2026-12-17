---
name: recommendations
description: "Recommend active listings similar to one the user likes, scored on price, beds, city, size and (when embedded) description similarity, with each price checked against recent sold comps from california_sold. Use for 'show me more like this one' or 'is this listing priced fairly'. Needs a listing ID or MLS number; to find listings first, use mls-search."
metadata: { "openclaw": { "emoji": "🏡", "requires": { "bins": ["node", "npm"] } } }
---

# Recommendations

Scores active `rets_property` listings against one the user likes with the handbook's
hybrid model (up to 60 points for price, beds, city and size, plus up to 40 for
description similarity from the Week 6 embeddings), then checks each price against
recent sales in `california_sold`. The project lives two folders up from this skill;
credentials come from its `.env`.

## Run it

```bash
npm --prefix {baseDir}/../.. run --silent recommend -- --json <listing ID or MLS number>
```

Optional: `--top 1-20` (default 5).

## Output (`--json`)

- `target`: the listing the user likes, as a `card`, with its `comps`.
- `recommendations[]`: `card`, `score` (`total`, plus points for `price`, `beds`,
  `city`, `sqft` and `semantic`), and `comps`.
- `comps`: `compPrice`, `listPrice`, `compCount`, `avgPricePerSqft`, `deltaPct`
  (positive = priced above comps) and `assessment` (below / in line with / above
  comps, or not enough comps).
- `semanticUsed`: false means listings aren't embedded yet, so scores are out of 60.
- `markdown`: ready-to-show results.

## Rules

- Pass only a listing ID or MLS number; never SQL.
- Present the comp check as informational, not an appraisal or financial advice.
- If `semanticUsed` is false, the user can run `npm run embed` (it calls the OpenAI
  API, which costs money). Don't run it yourself.
- `Error:` with exit code 1 means a bad ID or the database is unavailable. Report it;
  don't retry in a loop.
