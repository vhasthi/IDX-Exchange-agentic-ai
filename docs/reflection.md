# Written reflection

> Template: replace each prompt with your own words. The facts below are reminders of
> what happened during the build, to jog your memory; the reflection should be yours.

## What worked

_Prompt: which parts are you proudest of, and why did they work?_

Reminders:
- Checking the handbook's assumptions against the real data (pool/view stored as `"1"`,
  `CloseDate` as text, far-future dates, list prices off by 10×).
- Parameterized SQL and whitelists throughout; a test suite per week.
- Hybrid search: SQL filters first, then embeddings to rank.

## What was hard

_Prompt: what took longer than expected, and what did you learn from it?_

Reminders:
- Local setup: MySQL install on macOS 14 (Homebrew build failed; official installer used),
  root password reset, Anaconda's old `mysql` client shadowing the new one.
- WhatsApp temporarily refusing to link a new device.

## What you would change

_Prompt: with another week (or starting over), what would you do differently?_

Ideas to consider:
- Use an LLM for intent classification as a fallback to the rules.
- Store embeddings in a vector index (e.g. MySQL HeatWave or pgvector) instead of scanning.
- A hard human-approval step for email outside the agent (OpenClaw exec approval).

## What you'd tell the next intern

_Prompt: one or two practical tips._
