import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  DRAFT_TTL_MS,
  discardDraft,
  draftEmail,
  fileDraftStore,
  memoryDraftStore,
  sendApprovedEmail,
  type MailTransport,
} from "../src/skills/email/index.js";
import { MAX_RESULT_ROWS, checkAddress, checkSubject, redactSecrets } from "../src/skills/email/guardrails.js";
import { buildMarketReport } from "../src/skills/email/marketReport.js";
import type { MarketStatsOutput } from "../src/skills/marketStats/index.js";
import { MAX_PAGE_SIZE, buildPropertySql } from "../src/skills/propertySearch/searchProperties.js";
import { MAX_COMPS } from "../src/skills/propertySearch/soldComps.js";
import { MAX_TOP_K as SEMANTIC_MAX_TOP_K } from "../src/skills/semanticSearch/index.js";
import { parsePropertyQuery } from "../src/skills/propertySearch/parsePropertyQuery.js";

function fakeTransport(fail?: string) {
  const sent: { to: string; subject: string; html: string }[] = [];
  const transport: MailTransport = {
    async sendMail(msg) {
      if (fail) throw new Error(fail);
      sent.push(msg);
    },
  };
  return { transport, sent };
}

const FROM = "agent@example.com";
const input = { to: "Client@Example.com", subject: "Homes in Irvine", text: "Here are 3 listings." };

// ---------- draft, then approve ----------

test("drafting never sends; it saves a pending draft with an approval code", async () => {
  const store = memoryDraftStore();
  const { transport, sent } = fakeTransport();
  const r = await draftEmail(store, input);
  assert.equal(r.status, "pending_approval");
  assert.equal(r.draft.to, "client@example.com");
  assert.match(r.draft.approvalCode, /^[A-Z2-9]{6}$/);
  assert.match(r.preview, /NOT SENT/);
  assert.match(r.preview, new RegExp(`approve ${r.draft.id} ${r.draft.approvalCode}`));
  assert.equal(sent.length, 0);
  void transport;
});

test("sending requires the draft's approval code", async () => {
  const store = memoryDraftStore();
  const { transport, sent } = fakeTransport();
  const { draft } = await draftEmail(store, input);
  await assert.rejects(sendApprovedEmail(store, transport, { id: draft.id, approvalCode: "", from: FROM }), /doesn't match/);
  await assert.rejects(sendApprovedEmail(store, transport, { id: draft.id, approvalCode: "WRONG1", from: FROM }), /doesn't match/);
  assert.equal(sent.length, 0);
  assert.equal((await store.get(draft.id))!.status, "pending_approval");

  const done = await sendApprovedEmail(store, transport, { id: draft.id, approvalCode: draft.approvalCode.toLowerCase(), from: FROM });
  assert.equal(done.status, "sent");
  assert.deepEqual(sent.map((m) => [m.to, m.subject]), [["client@example.com", "Homes in Irvine"]]);
});

test("an approved draft can't be sent twice, and a discarded one can't be sent", async () => {
  const store = memoryDraftStore();
  const { transport, sent } = fakeTransport();
  const a = (await draftEmail(store, input)).draft;
  await sendApprovedEmail(store, transport, { id: a.id, approvalCode: a.approvalCode, from: FROM });
  await assert.rejects(sendApprovedEmail(store, transport, { id: a.id, approvalCode: a.approvalCode, from: FROM }), /already sent/);

  const b = (await draftEmail(store, input)).draft;
  await discardDraft(store, b.id);
  await assert.rejects(sendApprovedEmail(store, transport, { id: b.id, approvalCode: b.approvalCode, from: FROM }), /discarded/);
  assert.equal(sent.length, 1);
});

test("old drafts expire instead of being sent", async () => {
  const store = memoryDraftStore();
  const { transport, sent } = fakeTransport();
  const created = new Date("2026-12-01T00:00:00Z");
  const { draft } = await draftEmail(store, { ...input, now: created });
  const late = new Date(created.getTime() + DRAFT_TTL_MS + 1);
  await assert.rejects(sendApprovedEmail(store, transport, { id: draft.id, approvalCode: draft.approvalCode, from: FROM, now: late }), /72 hours/);
  assert.equal(sent.length, 0);
});

test("unknown or malformed draft IDs are rejected", async () => {
  const store = memoryDraftStore();
  const { transport } = fakeTransport();
  await assert.rejects(sendApprovedEmail(store, transport, { id: "../../.env", approvalCode: "ABCDEF", from: FROM }), /Unknown draft/);
  await assert.rejects(sendApprovedEmail(store, transport, { id: "d_000000000000", approvalCode: "ABCDEF", from: FROM }), /Unknown draft/);
});

test("a failed send keeps the draft pending and never leaks the password", async () => {
  const store = memoryDraftStore();
  const env = { EMAIL_PASSWORD: "abcd efgh ijkl mnop" };
  const saved = process.env.EMAIL_PASSWORD;
  process.env.EMAIL_PASSWORD = env.EMAIL_PASSWORD;
  try {
    const { transport } = fakeTransport(`Invalid login for user with pass ${env.EMAIL_PASSWORD}`);
    const { draft } = await draftEmail(store, input);
    await assert.rejects(
      sendApprovedEmail(store, transport, { id: draft.id, approvalCode: draft.approvalCode, from: FROM }),
      (err: Error) => !err.message.includes(env.EMAIL_PASSWORD) && /\[redacted\]/.test(err.message),
    );
    const after = (await store.get(draft.id))!;
    assert.equal(after.status, "pending_approval");
    assert.ok(!after.lastError!.includes(env.EMAIL_PASSWORD));
  } finally {
    if (saved === undefined) delete process.env.EMAIL_PASSWORD;
    else process.env.EMAIL_PASSWORD = saved;
  }
});

test("drafts survive between messages in the file store", async () => {
  const dir = await mkdtemp(join(tmpdir(), "drafts-"));
  try {
    const store = fileDraftStore(dir);
    const { draft } = await draftEmail(store, input);
    const again = fileDraftStore(dir);
    assert.equal((await again.get(draft.id))!.approvalCode, draft.approvalCode);
    assert.equal((await again.list()).length, 1);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

// ---------- input guardrails ----------

test("one valid recipient only, and no header injection", async () => {
  assert.equal(checkAddress(" a.b+c@example.co "), "a.b+c@example.co");
  for (const bad of ["", "not-an-email", "a@b.com, c@d.com", "Name <a@b.com>", "a@b.com\nBcc: x@y.com"]) {
    assert.throws(() => checkAddress(bad), /valid email/, bad);
  }
  assert.throws(() => checkSubject("Hi\r\nBcc: x@y.com"), /line breaks/);
  await assert.rejects(draftEmail(memoryDraftStore(), { ...input, text: "   " }), /empty/);
});

test("the HTML body is escaped", async () => {
  const { draft } = await draftEmail(memoryDraftStore(), { ...input, text: "<script>alert(1)</script>" });
  assert.ok(!draft.html.includes("<script>"));
  assert.match(draft.html, /&lt;script&gt;/);
});

test("secrets from .env and API-key-shaped strings are redacted", () => {
  const env = { MYSQL_PASSWORD: "hunter22", OPENAI_API_KEY: "sk-proj-abcdefghijklmnopqrstuv", EMAIL_PASSWORD: undefined };
  const out = redactSecrets("db hunter22 key sk-proj-abcdefghijklmnopqrstuv other sk-another1234567890abcd", env);
  assert.equal(out, "db [redacted] key [redacted] other [redacted]");
});

// ---------- no bulk export ----------

test("every query path returns at most 50 rows", () => {
  assert.equal(MAX_RESULT_ROWS, 50);
  assert.ok(MAX_PAGE_SIZE <= MAX_RESULT_ROWS);
  assert.ok(MAX_COMPS <= MAX_RESULT_ROWS);
  assert.ok(SEMANTIC_MAX_TOP_K <= MAX_RESULT_ROWS);
  const filters = parsePropertyQuery("condos in Irvine");
  assert.throws(() => buildPropertySql(filters, { limit: 51 }), /limit/);
  assert.match(buildPropertySql(filters, { limit: 50 }).sql, /LIMIT 51\b|LIMIT 50\b/);
});

// ---------- weekly market report ----------

test("the weekly market report template is filled from market stats", () => {
  const stats = {
    scope: { city: "Pasadena", zip: null, type: null, months: 6, groupBy: "none" },
    overall: { sales: 412, medianClosePrice: 1_250_000, medianPricePerSqft: 735, avgDaysOnMarket: 24.4, listToClosePct: 101.2 },
    trend: [
      { month: "2026-08", sales: 70, medianClosePrice: 1_230_000, changes: { medianClosePrice: { mom: null }, medianPricePerSqft: { mom: null }, avgDaysOnMarket: { mom: null } } },
      { month: "2026-09", sales: 41, medianClosePrice: 1_260_000, changes: { medianClosePrice: { mom: 2.4 }, medianPricePerSqft: { mom: -1 }, avgDaysOnMarket: { mom: 5 } } },
    ],
    inventory: { activeListings: 180, monthsOfSupply: 2.6 },
    read: { summary: "A seller's market: 2.6 months of supply." },
  } as unknown as MarketStatsOutput;
  const r = buildMarketReport(stats, new Date("2026-12-14T12:00:00Z"));
  assert.equal(r.subject, "Weekly market report: Pasadena — week of 2026-12-14");
  assert.match(r.text, /Median sale price: \$1,250,000 \(\+2\.4% vs prior month\)/);
  assert.match(r.text, /List-to-close ratio: 101\.2% of asking/);
  assert.match(r.text, /2026-09: 41 sales, median \$1,260,000/);
  assert.match(r.text, /not financial advice/);
  assert.match(r.html, /<table/);
  assert.ok(!r.html.includes("<script"));
});
