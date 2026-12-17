import { test } from "node:test";
import assert from "node:assert/strict";
import type { ListingCard } from "../src/skills/propertySearch/formatCards.js";
import type { PropertySearchOutput } from "../src/skills/propertySearch/index.js";
import type { AgentRegistry, OrchestratorOutput } from "../src/skills/orchestrator/index.js";
import { memorySessionStore } from "../src/skills/orchestrator/session.js";
import {
  ERROR_REPLY,
  MAX_REPLY_CHARS,
  formatForWhatsApp,
  listingCardText,
  markdownToWhatsApp,
  onWhatsAppMessage,
} from "../src/skills/whatsapp/index.js";

function card(id: string, over: Partial<ListingCard> = {}): ListingCard {
  return {
    kind: "active", id, mlsNumber: `OC${id}`, address: `${id} Goldenbush, Irvine 92618`, price: 999_000, beds: 3,
    baths: 3, sqft: 1688, pricePerSqft: 592, type: "Condominium", yearBuilt: 2004, hoaMonthly: null, daysOnMarket: 12,
    features: [], location: null, photoCount: 0, agent: null, office: null, markdown: `**$999,000** ${id}`, ...over,
  };
}

function agents(fail?: string): AgentRegistry {
  const search = async (): Promise<PropertySearchOutput> => {
    if (fail) throw new Error(fail);
    return {
      intent: "active",
      filters: {} as PropertySearchOutput["filters"],
      active: { cards: ["1", "2", "3", "4", "5", "6"].map((id) => card(id)), hasMore: true, nextCursor: "x" },
      markdown: "**6 listings**",
    };
  };
  return {
    propertySearchAgent: search,
    marketStatsAgent: async () => ({ markdown: "### Pasadena\n\n**Median price** $1,200,000 · up 3% MoM" }) as never,
    recommendationAgent: async () => ({ recommendations: [], markdown: "none" }) as never,
    ragAgent: async () => ({ markdown: "**DOM** means days on market [1]." }) as never,
  };
}

test("listing card uses the handbook's emoji layout", () => {
  assert.equal(
    listingCardText(card("10")),
    "🏠 *10 Goldenbush, Irvine 92618*\n💰 $999,000 | 🛏 3bd/3ba | 📐 1,688 sqft\n📅 12 days on market\nMLS# OC10",
  );
});

test("missing values are left out instead of printing null or undefined", () => {
  const text = listingCardText(card("10", { price: null, baths: null, sqft: null, daysOnMarket: null, mlsNumber: null }));
  assert.doesNotMatch(text, /null|undefined|NaN/);
  assert.match(text, /🛏 3bd/);
  assert.match(text, /ID 10/);
});

test("markdown becomes WhatsApp formatting", () => {
  const md = "### Market update\n\n**Median** $1.2M\n\n| City | Price |\n|---|---|\n| Irvine | $1.2M |\n\n> note\n\nSee [docs](https://example.com) and `npm run embed`.";
  const wa = markdownToWhatsApp(md);
  assert.equal(wa, "*Market update*\n\n*Median* $1.2M\n\nCity · Price\nIrvine · $1.2M\n\nnote\n\nSee docs (https://example.com) and npm run embed.");
});

test("a search reply shows at most 5 cards and offers more", async () => {
  const reply = await onWhatsAppMessage("3-bed homes in Irvine", "+15551234567", { agents: agents(), sessions: memorySessionStore() });
  assert.equal((reply.match(/🏠/g) ?? []).length, 5);
  assert.match(reply, /Ask for more/);
  assert.doesNotMatch(reply, /\*\*|###/);
});

test("a mixed question gets one section per agent", async () => {
  const reply = await onWhatsAppMessage(
    "Find me affordable homes in Pasadena and tell me whether prices are rising.",
    "+15551234567",
    { agents: agents(), sessions: memorySessionStore() },
  );
  assert.match(reply, /^\*Listings\*/);
  assert.match(reply, /\*Market update\*/);
  assert.match(reply, /up 3% MoM/);
});

test("follow-ups from the same WhatsApp number share a session", async () => {
  const sessions = memorySessionStore();
  await onWhatsAppMessage("condos in Irvine", "+15551234567", { agents: agents(), sessions });
  assert.equal((await sessions.get("+15551234567")).lastResults[0], "1");
  assert.deepEqual((await sessions.get("+15559999999")).lastResults, []);
});

test("errors give a friendly reply and log only the message", async () => {
  const logs: string[] = [];
  const deps = { agents: agents(), sessions: memorySessionStore(), log: (m: string) => logs.push(m) };
  const reply = await onWhatsAppMessage("", "+15551234567", deps);
  assert.equal(reply, ERROR_REPLY);
  assert.equal(logs.length, 1);
  assert.doesNotMatch(logs[0], /\+1555/);
});

test("an agent failure still answers, and a failing typing indicator doesn't block the reply", async () => {
  const reply = await onWhatsAppMessage("condos in Irvine", "+15551234567", {
    agents: agents("database is down"),
    sessions: memorySessionStore(),
    sendTypingIndicator: async () => {
      throw new Error("no indicator");
    },
  });
  assert.match(reply, /Couldn't get this part: database is down/);
});

test("long replies are capped", () => {
  const long = "word ".repeat(2000);
  const out = { query: "q", userId: "u", intent: "knowledge", tasks: [{ agent: "ragAgent", query: "q", city: null, status: "ok", result: { markdown: long } }], response: long } as unknown as OrchestratorOutput;
  const reply = formatForWhatsApp(out);
  assert.ok(reply.length <= MAX_REPLY_CHARS + 80);
  assert.match(reply, /narrower question/);
});
