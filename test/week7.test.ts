import { test } from "node:test";
import assert from "node:assert/strict";
import type { Pool } from "mysql2/promise";
import type { ListingRow } from "../src/skills/propertySearch/searchProperties.js";
import { pricePoints, scoreListing, sqftPoints } from "../src/skills/recommendations/scoring.js";
import { assess, buildCompValidationSql, validateWithComps } from "../src/skills/recommendations/comps.js";
import { recommend } from "../src/skills/recommendations/index.js";

const placeholders = (sql: string) => (sql.match(/\?/g) ?? []).length;

function listing(id: string, city: string, price: number | null, beds: number, sqft: number | null, type = "Condominium"): ListingRow {
  return {
    L_ListingID: id, L_DisplayId: `MLS${id}`, L_Address: `${id} Main St`, L_City: city, L_Zip: "92618",
    price, beds, baths: 2, sqft, type, status: "Active", lat: null, lng: null, YearBuilt: 2000,
    AssociationFee: null, DaysOnMarket: 10, PoolPrivateYN: null, ViewYN: null, FireplaceYN: null, PhotoCount: 0,
    LA1_UserFirstName: null, LA1_UserLastName: null, LO1_OrganizationName: null,
  };
}

// ---------- scoring ----------

test("price points follow the handbook bands", () => {
  assert.equal(pricePoints(1_000_000, 1_049_999), 20);
  assert.equal(pricePoints(1_000_000, 1_050_000), 12);
  assert.equal(pricePoints(1_000_000, 1_149_999), 12);
  assert.equal(pricePoints(1_000_000, 1_150_000), 5);
  assert.equal(pricePoints(1_000_000, 1_300_000), 0);
  assert.equal(pricePoints(null, 1_000_000), 0);
  assert.equal(pricePoints("999000", 999000), 20); // mysql2 can return numbers as strings
});

test("sq ft points follow the handbook bands and ignore missing sizes", () => {
  assert.equal(sqftPoints(1600, 1899), 10);
  assert.equal(sqftPoints(1600, 1900), 5);
  assert.equal(sqftPoints(1600, 2300), 0);
  assert.equal(sqftPoints(1600, null), 0);
  assert.equal(sqftPoints(0, 0), 0);
});

test("perfect structured match scores 60, plus up to 40 semantic", () => {
  const a = { price: 1_000_000, beds: 3, city: "Irvine", sqft: 1600 };
  assert.equal(scoreListing(a, a).structured, 60);
  assert.equal(scoreListing(a, a).semantic, null);
  assert.equal(scoreListing(a, a, 0.5).total, 80);
  assert.equal(scoreListing(a, a, 1).total, 100);
});

test("city match ignores case and spaces; negative cosine adds nothing", () => {
  const s = scoreListing(
    { price: null, beds: null, city: "Irvine", sqft: null },
    { price: null, beds: null, city: " irvine ", sqft: null },
    -0.3,
  );
  assert.equal(s.city, 15);
  assert.equal(s.beds, 0); // two missing bed counts are not a match
  assert.equal(s.semantic, 0);
  assert.equal(s.total, 15);
});

// ---------- comp validation ----------

test("assessment: within ±5% is in line; too few comps can't be judged", () => {
  assert.deepEqual(assess(1_040_000, 1_000_000, 10), { deltaPct: 4, assessment: "in line with comps" });
  assert.deepEqual(assess(1_100_000, 1_000_000, 10), { deltaPct: 10, assessment: "above comps" });
  assert.deepEqual(assess(900_000, 1_000_000, 10), { deltaPct: -10, assessment: "below comps" });
  assert.equal(assess(900_000, 1_000_000, 2).assessment, "not enough comps");
  assert.equal(assess(900_000, null, 10).assessment, "not enough comps");
});

test("comp SQL binds city, type and a ±20% sq ft band", () => {
  const { sql, params } = buildCompValidationSql("Irvine", 1500, "Condominium");
  assert.equal(placeholders(sql), params.length);
  assert.ok(!sql.includes("Irvine"));
  assert.ok(params.includes("Irvine") && params.includes("Condominium"));
  assert.deepEqual(params.slice(-2), [1200, 1800]);
});

test("comps fall back to all property types when the same type has too few sales", async () => {
  const seen: unknown[][] = [];
  const pool = {
    async query(_sql: string, params: unknown[]) {
      seen.push(params);
      const sameType = params.includes("Condominium");
      return [[sameType ? { avgPpsf: 700, compCount: 1 } : { avgPpsf: "600.4", compCount: 12 }]];
    },
  } as unknown as Pool;
  const v = await validateWithComps(pool, { city: "Irvine", sqft: 1000, price: 660_000, type: "Condominium" });
  assert.equal(seen.length, 2);
  assert.equal(v.matchedType, false);
  assert.equal(v.compCount, 12);
  assert.equal(v.compPrice, 600_400);
  assert.equal(v.assessment, "above comps");
});

test("no sq ft means no comp check instead of dividing by zero", async () => {
  const pool = { query: async () => assert.fail("should not query") } as unknown as Pool;
  const v = await validateWithComps(pool, { city: "Irvine", sqft: null, price: 900_000 });
  assert.equal(v.compPrice, null);
  assert.equal(v.assessment, "not enough comps");
});

// ---------- recommend ----------

function fakeDb(rows: ListingRow[]) {
  const pool = {
    async query(sql: string, params: unknown[] = []) {
      if (sql.includes("LIMIT 1")) return [rows.filter((r) => r.L_ListingID === params[0] || r.L_DisplayId === params[1])];
      if (sql.includes("information_schema")) return [[{ n: 0 }]]; // `npm run embed` not run yet
      if (sql.includes("FROM california_sold")) return [[{ avgPpsf: 600, compCount: 8 }]];
      if (sql.includes("FROM rets_property")) {
        assert.equal(placeholders(sql), params.length);
        return [rows.filter((r) => r.L_ListingID !== params[1])];
      }
      throw new Error(`unexpected SQL: ${sql}`);
    },
  } as unknown as Pool;
  return pool;
}

test("recommend ranks the closest listing first, scores out of 60 without embeddings, and checks comps", async () => {
  const rows = [
    listing("100", "Irvine", 1_000_000, 3, 1600),
    listing("200", "Irvine", 1_020_000, 3, 1650), // same city, beds, close price and size
    listing("300", "Irvine", 1_400_000, 2, 2400), // same city only
    listing("400", "Tustin", 1_010_000, 3, 1600), // everything but city
  ];
  const out = await recommend(fakeDb(rows), "100", 3);
  assert.deepEqual(out.recommendations.map((r) => r.card.id), ["200", "400", "300"]);
  assert.equal(out.recommendations[0].score.total, 60);
  assert.equal(out.semanticUsed, false);
  assert.equal(out.target.comps.compPrice, 960_000);
  assert.ok(out.recommendations.every((r) => r.comps.compCount === 8));
  assert.match(out.markdown, /npm run embed/);
});

test("recommend looks up the target by ID and rejects bad input", async () => {
  const rows = [listing("100", "Irvine", 1_000_000, 3, 1600), listing("200", "Irvine", 1_000_000, 3, 1600)];
  const out = await recommend(fakeDb(rows), "100");
  assert.equal(out.target.card.id, "100");
  await assert.rejects(recommend(fakeDb(rows), "1; DROP TABLE x"), /listing ID/);
  await assert.rejects(recommend(fakeDb(rows), "999"), /No listing found/);
  await assert.rejects(recommend(fakeDb(rows), "100", 0), /topK/);
});
