// Week 10: WhatsApp communication layer.
//
// WhatsApp → OpenClaw channel → onWhatsAppMessage() → orchestrate() → agents → reply.
// OpenClaw owns the WhatsApp connection (login, receiving, typing indicator, sending);
// this file turns one incoming message into one reply that reads well in WhatsApp.
//
// Changes from the handbook:
// - WhatsApp doesn't render markdown headings, **bold** or tables, so everything is
//   converted to WhatsApp formatting (*bold*, _italic_) instead of only listing results.
// - Listings and recommendations use the handbook's emoji card; missing values are
//   skipped instead of printing "$null" or "undefined days on market".
// - Replies are capped below WhatsApp's practical message size.
// - Errors are logged by message only (never the request, phone number or secrets).

import type { ListingCard } from "../propertySearch/formatCards.js";
import type { PropertySearchOutput } from "../propertySearch/index.js";
import type { RecommendOutput } from "../recommendations/index.js";
import { orchestrate, TITLES, type OrchestratorDeps, type OrchestratorOutput, type TaskResult } from "../orchestrator/index.js";

export const MAX_REPLY_CHARS = 3500;
export const MAX_CARDS = 5;
export const ERROR_REPLY = "Sorry, I hit an issue. Please try again.";

const int = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });

/** Handbook formatForWhatsApp() listing card. */
export function listingCardText(c: ListingCard): string {
  const size = [
    c.beds !== null && `${c.beds}bd`,
    c.baths !== null && `${c.baths}ba`,
  ].filter(Boolean).join("/");
  const facts = [
    c.price !== null && `💰 $${int.format(c.price)}`,
    size && `🛏 ${size}`,
    c.sqft !== null && `📐 ${int.format(c.sqft)} sqft`,
  ].filter(Boolean).join(" | ");
  return [
    `🏠 *${c.address}*`,
    facts,
    c.daysOnMarket !== null ? `📅 ${c.daysOnMarket} days on market` : "",
    c.mlsNumber ? `MLS# ${c.mlsNumber}` : `ID ${c.id}`,
  ].filter(Boolean).join("\n");
}

/** Markdown from the agents → WhatsApp formatting. */
export function markdownToWhatsApp(md: string): string {
  return md
    .replace(/^[ \t]*\|?[ \t]*:?-{2,}[-:| \t]*\n?/gm, "") // table separator rows
    .replace(/^[ \t]*\|(.+)\|[ \t]*$/gm, (_, row: string) => row.split("|").map((c) => c.trim()).filter(Boolean).join(" · "))
    .replace(/^#{1,6}\s*(.+)$/gm, "*$1*") // headings → bold line
    .replace(/\*\*(.+?)\*\*/g, "*$1*") // **bold** → *bold*
    .replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, "$1 ($2)") // links
    .replace(/^>\s?/gm, "") // quotes
    .replace(/`([^`\n]+)`/g, "$1") // inline code
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function cap(text: string): string {
  if (text.length <= MAX_REPLY_CHARS) return text;
  const cut = text.slice(0, MAX_REPLY_CHARS);
  const end = cut.lastIndexOf("\n\n");
  return `${end > MAX_REPLY_CHARS / 2 ? cut.slice(0, end) : cut}\n\n_…reply with a narrower question to see more._`;
}

function taskText(t: TaskResult): string {
  if (t.status !== "ok" || !t.result) return `_Couldn't get this part: ${t.error ?? "unknown error"}_`;
  if (t.agent === "propertySearchAgent") {
    const r = t.result as PropertySearchOutput;
    const cards = r.active?.cards ?? [];
    // Sold-comps answers keep their own summary; active results use the emoji cards.
    if (cards.length && !r.sold) {
      const more = cards.length > MAX_CARDS || r.active?.hasMore ? "\n\n_Ask for more to see the next results._" : "";
      return cards.slice(0, MAX_CARDS).map(listingCardText).join("\n\n") + more;
    }
  }
  if (t.agent === "recommendationAgent") {
    const r = t.result as RecommendOutput;
    if (r.recommendations.length) {
      return r.recommendations
        .slice(0, MAX_CARDS)
        .map((rec, i) => {
          const comps = rec.comps.assessment === "not enough comps"
            ? "Comps: not enough recent sales"
            : `Comps: ${rec.comps.assessment}${rec.comps.deltaPct !== null ? ` (${rec.comps.deltaPct > 0 ? "+" : ""}${rec.comps.deltaPct}%)` : ""}`;
          return `${i + 1}. ${listingCardText(rec.card)}\n📊 ${comps}`;
        })
        .join("\n\n");
    }
  }
  return markdownToWhatsApp((t.result as { markdown: string }).markdown);
}

/** Handbook formatForWhatsApp(), for every kind of answer the orchestrator returns. */
export function formatForWhatsApp(result: OrchestratorOutput): string {
  if (!result.tasks.length) return cap(markdownToWhatsApp(result.response)) || "No results found.";
  const parts = result.tasks.map((t) => {
    const body = taskText(t);
    return result.tasks.length > 1 ? `*${TITLES[t.agent]}*\n${body}` : body;
  });
  return cap(parts.join("\n\n").trim()) || "No results found.";
}

export interface WhatsAppDeps extends OrchestratorDeps {
  sendTypingIndicator?: (userId: string) => Promise<void>;
  log?: (message: string) => void;
}

/** Handbook onWhatsAppMessage(): one incoming message → one reply. Never throws. */
export async function onWhatsAppMessage(message: string, userId: string, deps: WhatsAppDeps): Promise<string> {
  const log = deps.log ?? ((m: string) => console.error(m));
  try {
    await deps.sendTypingIndicator?.(userId).catch(() => {}); // a missing indicator shouldn't block the reply
    const result = await orchestrate(message, userId, deps);
    return formatForWhatsApp(result);
  } catch (err) {
    // Only the error message: no request text, phone number, or anything from .env.
    log(`Orchestration error: ${err instanceof Error ? err.message : String(err)}`);
    return ERROR_REPLY;
  }
}
