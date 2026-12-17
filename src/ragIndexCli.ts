// Build the RAG index from knowledge/ and data/knowledge/ (run before `npm run rag`).
//   npm run rag-index                                     # glossary + field docs (+ any saved market summaries)
//   npm run rag-index -- --market 'San Diego,Pasadena'    # also save Week 5 market summaries for these cities
//
// --market needs MySQL; the summaries go to data/knowledge/market/ (git-ignored, they
// come from the MLS data). Re-runs only embed chunks whose text changed.
// Needs OPENAI_API_KEY in .env.

import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createPool } from "./db.js";
import { runMarketStats } from "./skills/marketStats/index.js";
import { openAiEmbedder } from "./skills/semanticSearch/embeddings.js";
import { indexDocuments, INDEX_PATH, loadDocuments, loadIndex, saveIndex } from "./skills/rag/store.js";

const MARKET_DIR = "data/knowledge/market";

const args = process.argv.slice(2);
const values: Record<string, string> = {};
for (let i = 0; i < args.length; i++) {
  if (["--market", "--months"].includes(args[i])) values[args[i].slice(2)] = args[++i] ?? "";
}

async function saveMarketSummaries(cities: string[], months: number) {
  const pool = createPool();
  try {
    await mkdir(MARKET_DIR, { recursive: true });
    for (const city of cities) {
      const r = await runMarketStats(pool, { city, months });
      const slug = city.toLowerCase().replace(/[^a-z0-9]+/g, "-");
      const body = `# Market summary: ${city} (last ${months} months, as of ${new Date().toISOString().slice(0, 10)})\n\n${r.markdown}\n`;
      await writeFile(join(MARKET_DIR, `${slug}.md`), body);
      console.log(`Saved market summary for ${city}`);
    }
  } finally {
    await pool.end();
  }
}

try {
  const cities = (values.market ?? "").split(",").map((c) => c.trim()).filter(Boolean);
  const months = values.months ? Number(values.months) : 12;
  if (!Number.isInteger(months) || months < 1 || months > 60) throw new Error("--months must be 1–60");
  if (cities.length) await saveMarketSummaries(cities, months);

  const docs = await loadDocuments();
  if (!docs.length) throw new Error("No documents found in knowledge/ or data/knowledge/.");
  const embedder = openAiEmbedder();
  const { index, stats } = await indexDocuments(docs, embedder, await loadIndex());
  await saveIndex(index);
  for (const d of docs) console.log(`  ${d.path}: ${d.title}`);
  console.log(
    `Indexed ${stats.documents} documents into ${stats.chunks} chunks with ${embedder.model} ` +
      `(${stats.embedded} embedded, ${stats.reused} unchanged) → ${INDEX_PATH}`,
  );
} catch (err) {
  console.error(`Error: ${err instanceof Error ? err.message : String(err)}`);
  process.exitCode = 1;
}
