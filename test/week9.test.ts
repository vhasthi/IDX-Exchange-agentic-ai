import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { MarketStatsInput, MarketStatsOutput } from "../src/skills/marketStats/index.js";
import { parseMarketQuery } from "../src/skills/marketStats/index.js";
import type { PropertySearchInput, PropertySearchOutput } from "../src/skills/propertySearch/index.js";
import type { RecommendOutput } from "../src/skills/recommendations/index.js";
import type { RagOutput } from "../src/skills/rag/index.js";
import { classifyClause, classifyIntent, splitClauses } from "../src/skills/orchestrator/classifyIntent.js";
import { draftEmail, recipientName, toPlainText, type EmailDraft } from "../src/skills/orchestrator/emailDraft.js";
import { HELP, orchestrate, pickListing, type AgentRegistry } from "../src/skills/orchestrator/index.js";
import { fileSessionStore, memorySessionStore } from "../src/skills/orchestrator/session.js";

// ---------- fake agents: record every call, return just the fields the orchestrator reads ----------

function fakeAgents(opts: { fail?: Partial<Record<keyof AgentRegistry, string>>; searchIds?: string[] } = {}) {
  const calls: { agent: keyof AgentRegistry; input: unknown; at: number }[] = [];
  let running = 0;
  let maxConcurrent = 0;
  const tick = () => new Promise((r) => setTimeout(r, 5));
  const wrap = <I, O>(agent: keyof AgentRegistry, make: (input: I) => O) => async (input: I): Promise<O> => {
    calls.push({ agent, input, at: Date.now() });
    running++;
    maxConcurrent = Math.max(maxConcurrent, running);
    await tick();
    running--;
    if (opts.fail?.[agent]) throw new Error(opts.fail[agent]);
    return make(input);
  };
  const ids = opts.searchIds ?? ["111111", "222222", "333333"];
  const agents: AgentRegistry = {
    propertySearchAgent: wrap<PropertySearchInput, PropertySearchOutput>("propertySearchAgent", (i) => ({
      intent: "active",
      filters: { city: i.filters?.city ?? null } as PropertySearchOutput["filters"],
      active: { cards: ids.map((id) => ({ id, markdown: `**$900,000** home ${id}` })) as never, hasMore: false, nextCursor: null },
      markdown: `**3 listings in ${i.filters?.city ?? "?"}**`,
    })),
    marketStatsAgent: wrap<MarketStatsInput, MarketStatsOutput>("marketStatsAgent", (i) =>
      ({ scope: { city: i.city ?? null }, markdown: `Median $/sqft in ${i.city ?? "?"} is up 4% year over year.` }) as unknown as MarketStatsOutput,
    ),
    recommendationAgent: wrap<string, RecommendOutput>("recommendationAgent", (id) =>
      ({ recommendations: [{ card: { id: "999999" } }], markdown: `Homes like ${id}` }) as unknown as RecommendOutput,
    ),
    ragAgent: wrap<string, RagOutput>("ragAgent", (q) => ({ answer: "Days on market [1].", markdown: `Answer to: ${q}` }) as unknown as RagOutput),
  };
  return { agents, calls, maxConcurrent: () => maxConcurrent };
}

const agentsUsed = (out: { tasks: { agent: string }[] }) => out.tasks.map((t) => t.agent);

// ---------- intent classification ----------

test("each single-intent question routes to one agent", async () => {
  const cases: [string, string][] = [
    ["3-bedroom condos in Irvine under $1.5M with a pool", "search"],
    ["Is now a good time to buy in San Diego?", "market"],
    ["What is the average price per sq ft in Pasadena?", "market"],
    ["Are home prices rising in Pasadena?", "market"],
    ["Show me homes similar to 1190390523", "recommend"],
    ["more like the first one", "recommend"],
    ["What does DOM mean?", "knowledge"],
    ["What columns are in california_sold?", "knowledge"],
    ["What is a list-to-close ratio?", "knowledge"],
    ["Draft an email to my client with these listings", "email"],
    ["What's the weather like?", "unknown"],
  ];
  for (const [q, intent] of cases) assert.equal((await classifyIntent(q)).intent, intent, q);
});

test("the handbook example splits into search + market, both for Pasadena", async () => {
  const q = "Find me affordable homes in Pasadena and tell me whether prices are rising.";
  assert.deepEqual(splitClauses(q), ["Find me affordable homes in Pasadena", "tell me whether prices are rising"]);
  const plan = await classifyIntent(q);
  assert.equal(plan.intent, "mixed");
  assert.deepEqual(
    plan.tasks.map((t) => [t.agent, t.city]),
    [
      ["propertySearchAgent", "Pasadena"],
      ["marketStatsAgent", "Pasadena"],
    ],
  );
  assert.equal(parseMarketQuery("tell me whether prices are rising").focus, "trend");
});

test("other mixes: definition + market, search + email, three agents", async () => {
  const a = await classifyIntent("What does DOM mean and what is the average days on market in Irvine?");
  assert.deepEqual(agentsUsed(a), ["ragAgent", "marketStatsAgent"]);
  const b = await classifyIntent("Find condos in Irvine under $900k and draft an email to Sarah");
  assert.deepEqual(agentsUsed(b), ["propertySearchAgent", "emailDraftAgent"]);
  assert.equal(b.tasks[1].city, "Irvine");
  const c = await classifyIntent("Show me 3 bed homes in San Diego. Also is it a buyer's market? Then email it to my client.");
  assert.deepEqual(agentsUsed(c), ["propertySearchAgent", "marketStatsAgent", "emailDraftAgent"]);
  assert.ok(c.tasks.every((t) => t.city === "San Diego"));
});

test("'and' between places or features doesn't split the question", async () => {
  assert.deepEqual(splitClauses("homes with a pool and a view in Irvine"), ["homes with a pool and a view in Irvine"]);
  assert.equal(classifyClause("homes with a pool and a view in Irvine"), "propertySearchAgent");
});

// ---------- orchestration ----------

test("mixed query runs search and market in parallel and merges both answers", async () => {
  const fake = fakeAgents();
  const out = await orchestrate("Find me affordable homes in Pasadena and tell me whether prices are rising.", "u1", {
    agents: fake.agents,
    sessions: memorySessionStore(),
  });
  assert.equal(out.intent, "mixed");
  assert.equal(fake.maxConcurrent(), 2, "both agents were running at the same time");
  const search = fake.calls.find((c) => c.agent === "propertySearchAgent")!.input as PropertySearchInput;
  const market = fake.calls.find((c) => c.agent === "marketStatsAgent")!.input as MarketStatsInput;
  assert.equal(search.filters?.city, "Pasadena");
  assert.equal(search.sort, "price_asc", "'affordable' sorts cheapest first");
  assert.equal(market.city, "Pasadena");
  assert.equal(market.query, "tell me whether prices are rising");
  assert.match(out.response, /## Listings[\s\S]*3 listings in Pasadena[\s\S]*## Market update[\s\S]*up 4%/);
  assert.ok(out.tasks.every((t) => t.status === "ok"));
});

test("one agent failing still returns the other agent's answer", async () => {
  const fake = fakeAgents({ fail: { marketStatsAgent: "database unavailable" } });
  const out = await orchestrate("Find homes in Pasadena and tell me whether prices are rising", "u1", {
    agents: fake.agents,
    sessions: memorySessionStore(),
  });
  assert.deepEqual(out.tasks.map((t) => t.status), ["ok", "error"]);
  assert.match(out.response, /3 listings in Pasadena/);
  assert.match(out.response, /Couldn't get this part: database unavailable/);
});

test("single intents call only their own agent", async () => {
  const fake = fakeAgents();
  const deps = { agents: fake.agents, sessions: memorySessionStore() };
  const out = await orchestrate("What does DOM mean?", "u1", deps);
  assert.equal(out.intent, "knowledge");
  assert.deepEqual(fake.calls.map((c) => c.agent), ["ragAgent"]);
  assert.equal(out.response, "Answer to: What does DOM mean?", "no section headings for a single agent");
});

test("unknown questions get the help message and call nothing", async () => {
  const fake = fakeAgents();
  const out = await orchestrate("What's the weather like?", "u1", { agents: fake.agents, sessions: memorySessionStore() });
  assert.equal(out.response, HELP);
  assert.equal(fake.calls.length, 0);
});

test("recommend uses the session: last search results, by position", async () => {
  const fake = fakeAgents();
  const deps = { agents: fake.agents, sessions: memorySessionStore() };
  await orchestrate("Find homes in Pasadena", "u1", deps);
  const first = await orchestrate("show me more like the first one", "u1", deps);
  assert.equal(first.tasks[0].listingId, "111111");
  const second = await orchestrate("homes similar to the second one", "u2", deps);
  assert.equal(second.tasks[0].status, "error", "u2 has no session");
  assert.match(second.response, /Which listing\?/);
  // After a recommendation, "the first one" means the first recommendation.
  const again = await orchestrate("more like the first one", "u1", deps);
  assert.equal(again.tasks[0].listingId, "999999");
});

test("search then recommend in one question uses this request's results", async () => {
  const fake = fakeAgents({ searchIds: ["555555", "666666"] });
  const out = await orchestrate("Find condos in Irvine and show me more like the second one", "u1", {
    agents: fake.agents,
    sessions: memorySessionStore(),
  });
  assert.deepEqual(agentsUsed(out), ["propertySearchAgent", "recommendationAgent"]);
  assert.equal(out.tasks[1].listingId, "666666");
  assert.equal(fake.calls.at(-1)!.input, "666666");
});

test("email drafts from this request's results, else from the last answer, and never sends", async () => {
  const fake = fakeAgents();
  const deps = { agents: fake.agents, sessions: memorySessionStore() };
  const out = await orchestrate("Find homes in Pasadena and tell me whether prices are rising, then draft an email to Sarah", "u1", deps);
  const draft = out.tasks.find((t) => t.agent === "emailDraftAgent")!.result as EmailDraft;
  assert.equal(draft.to, "Sarah");
  assert.equal(draft.subject, "Pasadena: Listings and market update");
  assert.match(draft.body, /^Hi Sarah,/);
  assert.match(draft.body, /LISTINGS\n\n3 listings in Pasadena/);
  assert.ok(!draft.body.includes("**"), "markdown is stripped");
  assert.match(out.response, /Email draft \(not sent\)/);

  const later = await orchestrate("email that to my client", "u1", deps);
  assert.equal(later.tasks[0].status, "ok");
  assert.match((later.tasks[0].result as EmailDraft).body, /3 listings in Pasadena/);

  const empty = await orchestrate("draft an email to my client", "new-user", deps);
  assert.match(empty.response, /nothing to email yet/);
});

test("follow-ups about 'there' reuse the last city", async () => {
  const fake = fakeAgents();
  const deps = { agents: fake.agents, sessions: memorySessionStore() };
  await orchestrate("Find homes in Pasadena", "u1", deps);
  await orchestrate("are prices rising there?", "u1", deps);
  assert.equal((fake.calls.at(-1)!.input as MarketStatsInput).city, "Pasadena");
});

test("bad input is rejected before any agent runs", async () => {
  const fake = fakeAgents();
  const deps = { agents: fake.agents, sessions: memorySessionStore() };
  await assert.rejects(orchestrate("   ", "u1", deps), /Ask a question/);
  await assert.rejects(orchestrate("homes".repeat(300), "u1", deps), /under 1000/);
  await assert.rejects(orchestrate("homes in Irvine", "../../etc/passwd", deps), /userId/);
  assert.equal(fake.calls.length, 0);
});

// ---------- helpers ----------

test("picking a listing: explicit ID, ordinal, number, last", () => {
  const ids = ["a1", "b2", "c3"];
  assert.equal(pickListing("homes like 1190390523", ids), "1190390523");
  assert.equal(pickListing("more like this", ids), "a1");
  assert.equal(pickListing("like the third one", ids), "c3");
  assert.equal(pickListing("like #2", ids), "b2");
  assert.equal(pickListing("like the last one", ids), "c3");
  assert.equal(pickListing("like the fifth one", ids), null);
  assert.equal(pickListing("more like this", []), null);
});

test("email helpers: recipient names and plain text", () => {
  assert.equal(recipientName("draft an email to Sarah Lee"), "Sarah Lee");
  assert.equal(recipientName("email this to my client Maria"), "Maria");
  assert.equal(recipientName("email it to my client"), null);
  assert.equal(toPlainText("### Title\n**$1M** · _similarity 0.9_\n> quote"), "Title\n$1M · similarity 0.9\nquote");
  const d = draftEmail("write up a summary", [{ title: "Answer", markdown: "DOM is days on market." }]);
  assert.equal(d.to, null);
  assert.equal(d.subject, "Answer");
});

test("file sessions persist across store instances and hash the user ID", async () => {
  const dir = await mkdtemp(join(tmpdir(), "sessions-"));
  try {
    const fake = fakeAgents();
    await orchestrate("Find homes in Pasadena", "client@example.com", { agents: fake.agents, sessions: fileSessionStore(dir) });
    const out = await orchestrate("more like the second one", "client@example.com", { agents: fake.agents, sessions: fileSessionStore(dir) });
    assert.equal(out.tasks[0].listingId, "222222");
    const files = await readdir(dir);
    assert.equal(files.length, 1);
    assert.match(files[0], /^[0-9a-f]{32}\.json$/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
