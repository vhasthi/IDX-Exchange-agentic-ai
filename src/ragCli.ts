// Ask the RAG assistant from the terminal (also what the OpenClaw skill runs):
//   npm run rag -- 'What does DOM mean?'
//   npm run rag -- 'What columns are in california_sold?'
//   npm run rag -- --json --top 6 'What is a list-to-close ratio?'
//
// Flags: --json (full JSON), --top 1-12 (chunks retrieved, default 4), --min-score 0-1.
// Run `npm run rag-index` first. Needs OPENAI_API_KEY in .env; no database needed.

import "dotenv/config";
import { openAiEmbedder } from "./skills/semanticSearch/embeddings.js";
import { openAiChat, ragAnswer } from "./skills/rag/index.js";
import { loadIndex } from "./skills/rag/store.js";

const args = process.argv.slice(2);
const flags = new Set<string>();
const values: Record<string, string> = {};
const words: string[] = [];
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (["--top", "--min-score"].includes(a)) values[a.slice(2)] = args[++i] ?? "";
  else if (a.startsWith("--")) flags.add(a.slice(2));
  else words.push(a);
}

const question = words.join(" ");
if (!question) {
  console.error("Usage: npm run rag -- [--json] [--top 4] 'What does DOM mean?'");
  process.exit(1);
}

try {
  const index = await loadIndex();
  if (!index) throw new Error("No RAG index yet. Run `npm run rag-index` first.");
  const result = await ragAnswer(index, openAiEmbedder(index.model), openAiChat(), {
    question,
    topK: values.top ? Number(values.top) : undefined,
    minScore: values["min-score"] ? Number(values["min-score"]) : undefined,
  });
  console.log(flags.has("json") ? JSON.stringify(result, null, 2) : result.markdown);
} catch (err) {
  console.error(`Error: ${err instanceof Error ? err.message : String(err)}`);
  process.exitCode = 1;
}
