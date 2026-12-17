// Week 7 skill entry point: "more homes like this one", with comp-validated prices.

import type { Pool } from "mysql2/promise";
import { COLUMNS, type ListingRow } from "../propertySearch/searchProperties.js";
import { toListingCard, type ListingCard } from "../propertySearch/formatCards.js";
import { cosine, DEFAULT_MODEL, fromBlob } from "../semanticSearch/embeddings.js";
import { EMBEDDING_TABLE } from "../semanticSearch/store.js";
import { scoreListing, type ScoreBreakdown } from "./scoring.js";
import { validateWithComps, type CompValidation } from "./comps.js";

const MAX_CANDIDATES = 2000;
const PRICE_BAND = 300_000; // beyond this the handbook gives no price points

export interface Recommendation {
  card: ListingCard;
  score: ScoreBreakdown;
  comps: CompValidation;
}

export interface RecommendOutput {
  target: { card: ListingCard; comps: CompValidation };
  semanticUsed: boolean;
  candidates: number;
  recommendations: Recommendation[];
  markdown: string;
}

async function embeddingsTableExists(pool: Pool): Promise<boolean> {
  const [rows] = await pool.query(
    "SELECT COUNT(*) AS n FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?",
    [EMBEDDING_TABLE],
  );
  return Number((rows as { n: number }[])[0]?.n ?? 0) > 0;
}

async function loadEmbeddings(pool: Pool, ids: string[], model: string) {
  const out = new Map<string, Float32Array>();
  if (!ids.length) return out;
  const [rows] = await pool.query(
    `SELECT L_ListingID AS id, embedding FROM ${EMBEDDING_TABLE} WHERE model = ? AND L_ListingID IN (${ids.map(() => "?").join(", ")})`,
    [model, ...ids],
  );
  for (const r of rows as { id: string | number; embedding: Buffer }[]) out.set(String(r.id), fromBlob(r.embedding));
  return out;
}

export async function recommend(pool: Pool, listingId: string, topK = 5): Promise<RecommendOutput> {
  if (!/^\d{1,20}$/.test(listingId.trim())) throw new Error("Give a listing ID or MLS number (digits only).");
  if (!Number.isInteger(topK) || topK < 1 || topK > 20) throw new Error("topK must be 1–20");
  const id = listingId.trim();

  // 1. The listing the user likes (by listing ID or MLS display ID).
  const [tRows] = await pool.query(
    `SELECT ${COLUMNS} FROM rets_property WHERE L_ListingID = ? OR L_DisplayId = ? LIMIT 1`,
    [id, id],
  );
  const target = (tRows as ListingRow[])[0];
  if (!target) throw new Error(`No listing found with ID ${id}.`);
  const targetId = String(target.L_ListingID);

  // 2. Candidates: active listings in the same city, or within the price band.
  const where = ["L_Status = ?", "L_ListingID <> ?"];
  const params: (string | number)[] = ["Active", targetId];
  const price = target.price === null ? null : Number(target.price);
  if (price !== null) {
    where.push("(L_City = ? OR L_SystemPrice BETWEEN ? AND ?)");
    params.push(target.L_City ?? "", price - PRICE_BAND, price + PRICE_BAND);
  } else {
    where.push("L_City = ?");
    params.push(target.L_City ?? "");
  }
  const [cRows] = await pool.query(
    `SELECT ${COLUMNS} FROM rets_property WHERE ${where.join(" AND ")} ` +
      `ORDER BY (L_City = ?) DESC, ABS(L_SystemPrice - ?) LIMIT ${MAX_CANDIDATES}`,
    [...params, target.L_City ?? "", price ?? 0],
  );
  const candidates = cRows as ListingRow[];

  // 3. Embeddings, if `npm run embed` has been run. Otherwise score on structure only.
  const model = process.env.OPENAI_EMBEDDING_MODEL || DEFAULT_MODEL;
  const vectors = (await embeddingsTableExists(pool))
    ? await loadEmbeddings(pool, [targetId, ...candidates.map((c) => String(c.L_ListingID))], model)
    : new Map<string, Float32Array>();
  const targetVec = vectors.get(targetId) ?? null;

  // 4. Hybrid score and top K.
  const fields = (r: ListingRow) => ({ price: r.price, beds: r.beds, city: r.L_City, sqft: r.sqft });
  const scored = candidates
    .map((c) => {
      const vec = vectors.get(String(c.L_ListingID));
      const sim = targetVec && vec && vec.length === targetVec.length ? cosine(targetVec, vec) : null;
      return { row: c, score: scoreListing(fields(target), fields(c), sim) };
    })
    .sort((a, b) => b.score.total - a.score.total || String(a.row.L_ListingID).localeCompare(String(b.row.L_ListingID)))
    .slice(0, topK);

  // 5. Comp validation for the target and each recommendation.
  const comps = (r: ListingRow) => validateWithComps(pool, { city: r.L_City, sqft: r.sqft, price: r.price, type: r.type });
  const [targetComps, ...recComps] = await Promise.all([comps(target), ...scored.map((s) => comps(s.row))]);

  const out: RecommendOutput = {
    target: { card: toListingCard(target), comps: targetComps },
    semanticUsed: targetVec !== null,
    candidates: candidates.length,
    recommendations: scored.map((s, i) => ({ card: toListingCard(s.row), score: s.score, comps: recComps[i] })),
    markdown: "",
  };
  out.markdown = formatMarkdown(out);
  return out;
}

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });

function compLine(c: CompValidation): string {
  if (c.compPrice === null || c.assessment === "not enough comps") {
    return `_Comps: not enough recent sales to compare (${c.compCount} found, last ${c.months} months)._`;
  }
  const delta = c.deltaPct === null ? "" : ` (${c.deltaPct > 0 ? "+" : ""}${c.deltaPct}%)`;
  const scope = c.matchedType ? "same type" : "all types";
  return `_Comps: ${c.assessment}${delta} · comp price ${usd.format(c.compPrice)} from ${c.compCount} sales (${scope}, last ${c.months} months)._`;
}

function scoreLine(s: ScoreBreakdown): string {
  const semantic = s.semantic === null ? "" : ` + description ${s.semantic.toFixed(1)}`;
  return `_Score ${s.total.toFixed(1)}: price ${s.price}, beds ${s.beds}, city ${s.city}, size ${s.sqft}${semantic}_`;
}

export function formatMarkdown(out: RecommendOutput): string {
  const head = [
    "### Because you liked",
    `${out.target.card.markdown}\n${compLine(out.target.comps)}`,
  ].join("\n\n");
  if (!out.recommendations.length) return `${head}\n\nNo similar active listings found.`;
  const note = out.semanticUsed
    ? `_Ranked ${out.candidates.toLocaleString("en-US")} active listings on price, beds, city, size and description._`
    : `_Ranked ${out.candidates.toLocaleString("en-US")} active listings on price, beds, city and size (run \`npm run embed\` to also compare descriptions)._`;
  const cards = out.recommendations.map(
    (r, i) => `**${i + 1}.** ${scoreLine(r.score)}\n${r.card.markdown}\n${compLine(r.comps)}`,
  );
  return [head, "### Similar homes", note, ...cards].join("\n\n");
}
