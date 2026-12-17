// The single entry point (also what the OpenClaw idx-agent skill runs): one question in,
// routed to the right agent(s), one combined answer out.
//   npm run agent -- 'Find me affordable homes in Pasadena and tell me whether prices are rising.'
//   npm run agent -- --user client42 'show me more like the first one'
//   npm run agent -- --json 'What does DOM mean?'
//   npm run agent -- --plan 'condos in Irvine and draft an email to Sarah'   # routing only, runs nothing
//   npm run agent -- --whatsapp --user +15551234567 '3-bed homes in Irvine'  # reply formatted for WhatsApp
//
// --user keeps a separate session (last results, city) per user; default "local".

import "dotenv/config";
import { classifyIntent } from "./skills/orchestrator/classifyIntent.js";
import { orchestrate } from "./skills/orchestrator/index.js";
import { liveAgents } from "./skills/orchestrator/liveAgents.js";
import { fileSessionStore } from "./skills/orchestrator/session.js";
import { ERROR_REPLY, formatForWhatsApp } from "./skills/whatsapp/index.js";

const args = process.argv.slice(2);
const flags = new Set<string>();
const values: Record<string, string> = {};
const words: string[] = [];
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === "--user") values.user = args[++i] ?? "";
  else if (a.startsWith("--")) flags.add(a.slice(2));
  else words.push(a);
}

const query = words.join(" ");
if (!query) {
  console.error("Usage: npm run agent -- [--json | --whatsapp] [--plan] [--user id] 'Find homes in Pasadena and tell me whether prices are rising'");
  process.exit(1);
}

if (flags.has("plan")) {
  console.log(JSON.stringify(await classifyIntent(query), null, 2));
  process.exit(0);
}

const agents = liveAgents();
try {
  const result = await orchestrate(query, values.user || "local", { agents, sessions: fileSessionStore() });
  if (flags.has("whatsapp")) console.log(formatForWhatsApp(result));
  else console.log(flags.has("json") ? JSON.stringify(result, null, 2) : result.response);
} catch (err) {
  console.error(`Error: ${err instanceof Error ? err.message : String(err)}`);
  if (flags.has("whatsapp")) console.log(ERROR_REPLY); // the user still gets a reply
  process.exitCode = 1;
} finally {
  await agents.close();
}
