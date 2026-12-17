// Recommend listings similar to one the user likes (also what the OpenClaw skill runs):
//   npm run recommend -- 1190390523
//   npm run recommend -- --json --top 10 1190390523

import { createPool } from "./db.js";
import { recommend } from "./skills/recommendations/index.js";

const args = process.argv.slice(2);
let json = false;
let top: number | undefined;
const words: string[] = [];
for (let i = 0; i < args.length; i++) {
  if (args[i] === "--json") json = true;
  else if (args[i] === "--top") top = Number(args[++i]);
  else words.push(args[i]);
}

if (!words[0]) {
  console.error("Usage: npm run recommend -- [--json] [--top 5] <listing ID or MLS number>");
  process.exit(1);
}

const pool = createPool();
try {
  const result = await recommend(pool, words[0], top);
  console.log(json ? JSON.stringify(result, null, 2) : result.markdown);
} catch (err) {
  console.error(`Error: ${err instanceof Error ? err.message : String(err)}`);
  process.exitCode = 1;
} finally {
  await pool.end();
}