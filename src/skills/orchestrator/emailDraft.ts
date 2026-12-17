// Week 9: emailDraftAgent — turns agent results into a client-ready email draft.
//
// It only drafts: it returns a subject and plain-text body for the agent (or the user)
// to review and send. Nothing is sent from here, so a misrouted query can never email
// anyone. Content comes from results produced in the same request ("find condos in
// Irvine and draft an email to Sarah") or, failing that, from the user's last answer.

export interface DraftSection {
  title: string; // "Listings", "Market update", ...
  markdown: string;
}

export interface EmailDraft {
  to: string | null; // a recipient name if the request gave one ("to Sarah"); never an address
  subject: string;
  body: string;
  markdown: string;
}

/** Markdown from the other agents → plain text an email client shows cleanly. */
export function toPlainText(markdown: string): string {
  return markdown
    .replace(/^#{1,6}\s*/gm, "")
    .replace(/\*\*(.+?)\*\*/g, "$1")
    .replace(/(^|[\s(])_(.+?)_(?=[\s).,:;!?]|$)/gm, "$1$2")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/^>\s?/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

const NOT_NAMES = new Set(["My", "Me", "The", "A", "An", "Them", "Him", "Her", "Us", "Client", "Buyer", "Seller"]);

export function recipientName(request: string): string | null {
  const m = request.match(/\b(?:to|for)\s+(?:my\s+(?:client|buyer|seller)\s+)?([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)\b/);
  return m && !NOT_NAMES.has(m[1].split(" ")[0]) ? m[1] : null;
}

export function draftEmail(request: string, sections: DraftSection[], city: string | null = null): EmailDraft {
  const to = recipientName(request);
  const topics = sections.map((s) => s.title.toLowerCase());
  const subject = `${city ? `${city}: ` : ""}${topics.length ? topics.join(" and ").replace(/^./, (c) => c.toUpperCase()) : "Update"}`;

  const body = [
    `Hi${to ? ` ${to.split(" ")[0]}` : ""},`,
    city ? `Here's the information you asked about for ${city}.` : "Here's the information you asked about.",
    ...sections.map((s) => `${s.title.toUpperCase()}\n\n${toPlainText(s.markdown)}`),
    "Let me know if you'd like to see any of these homes or want more detail.",
    "Best regards,",
  ].join("\n\n");

  const markdown = [
    "### Email draft (not sent)",
    `**To:** ${to ?? "_add recipient_"}`,
    `**Subject:** ${subject}`,
    "```text\n" + body + "\n```",
  ].join("\n\n");
  return { to, subject, body, markdown };
}
