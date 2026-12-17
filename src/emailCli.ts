// Email agent (Week 11): draft, review, then approve. Nothing is sent without step 2.
//
//   npm run email -- report --city Pasadena --to client@example.com   # draft the weekly market report
//   npm run email -- draft --to client@example.com --subject "Homes in Irvine" --body "..."
//   npm run email -- list                                             # drafts waiting for approval
//   npm run email -- show d_0123456789ab                              # preview one draft
//   npm run email -- send d_0123456789ab ABC123                       # send, with the approval code
//   npm run email -- discard d_0123456789ab
//
// Add --json for machine-readable output. Sending needs EMAIL_USER and EMAIL_PASSWORD in .env.

import "dotenv/config";
import { createPool } from "./db.js";
import { discardDraft, draftEmail, fileDraftStore, previewMarkdown, sendApprovedEmail } from "./skills/email/index.js";
import { redactSecrets } from "./skills/email/guardrails.js";
import { weeklyMarketReport } from "./skills/email/marketReport.js";
import { gmailTransport } from "./skills/email/transport.js";

const [command, ...rest] = process.argv.slice(2);
const values: Record<string, string> = {};
const flags = new Set<string>();
const words: string[] = [];
for (let i = 0; i < rest.length; i++) {
  const a = rest[i];
  if (["--to", "--subject", "--body", "--city", "--months"].includes(a)) values[a.slice(2)] = rest[++i] ?? "";
  else if (a.startsWith("--")) flags.add(a.slice(2));
  else words.push(a);
}
const json = flags.has("json");
const store = fileDraftStore();
const print = (markdown: string, data: unknown) => console.log(json ? JSON.stringify(data, null, 2) : markdown);

try {
  switch (command) {
    case "report": {
      if (!values.city || !values.to) throw new Error("Usage: npm run email -- report --city Pasadena --to client@example.com");
      const months = values.months ? Number(values.months) : undefined;
      const pool = createPool();
      try {
        const report = await weeklyMarketReport(pool, values.city, months);
        const r = await draftEmail(store, { to: values.to, subject: report.subject, text: report.text, html: report.html, kind: "market_report" });
        print(r.preview, { status: r.status, draft: r.draft, preview: r.preview });
      } finally {
        await pool.end();
      }
      break;
    }
    case "draft": {
      if (!values.to || !values.subject || !values.body) {
        throw new Error('Usage: npm run email -- draft --to client@example.com --subject "..." --body "..."');
      }
      const r = await draftEmail(store, { to: values.to, subject: values.subject, text: values.body });
      print(r.preview, { status: r.status, draft: r.draft, preview: r.preview });
      break;
    }
    case "list": {
      const pending = (await store.list()).filter((d) => d.status === "pending_approval");
      const lines = pending.map((d) => `- ${d.id} · to ${d.to} · ${d.subject} · ${d.createdAt.slice(0, 16).replace("T", " ")}`);
      print(lines.length ? lines.join("\n") : "No drafts waiting for approval.", pending);
      break;
    }
    case "show": {
      const d = await store.get(words[0] ?? "");
      if (!d) throw new Error("Unknown draft ID.");
      print(d.status === "pending_approval" ? previewMarkdown(d) : `Draft ${d.id} is ${d.status}.`, d);
      break;
    }
    case "send": {
      const [id, code] = words;
      if (!id || !code) throw new Error("Usage: npm run email -- send <draft id> <approval code>");
      const transport = gmailTransport();
      const sent = await sendApprovedEmail(store, transport, { id, approvalCode: code, from: transport.from });
      print(`Sent "${sent.subject}" to ${sent.to} at ${sent.sentAt}.`, sent);
      break;
    }
    case "discard": {
      const d = await discardDraft(store, words[0] ?? "");
      print(`Discarded draft ${d.id}. Nothing was sent.`, d);
      break;
    }
    default:
      throw new Error("Commands: report, draft, list, show, send, discard. See the top of src/emailCli.ts.");
  }
} catch (err) {
  console.error(`Error: ${redactSecrets(err instanceof Error ? err.message : String(err))}`);
  process.exitCode = 1;
}
