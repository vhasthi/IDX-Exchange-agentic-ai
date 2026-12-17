// Week 11: email agent with a draft-then-approve workflow.
//
// STEP 1 draftEmail(): saves the email as a draft with status "pending_approval" and a
//   one-time approval code, and returns a preview. Nothing is sent.
// STEP 2 sendApprovedEmail(): sends one draft, and only when given that draft's ID and
//   its approval code. The code is shown with the preview, so the person approving has
//   seen exactly what will go out; a draft can be sent once, and expires after 72 hours.
//
// Changes from the handbook: drafts are saved (data/drafts/, git-ignored) so approval
// can happen in a later message; the recipient, subject and body are validated; the
// HTML body is escaped; and the mail transport is passed in, so tests never send.

import { randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { checkAddress, checkBody, checkSubject, escapeHtml, redactSecrets } from "./guardrails.js";

export const DRAFT_DIR = "data/drafts";
export const DRAFT_TTL_MS = 72 * 60 * 60 * 1000;
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O or 1/I mix-ups

export type DraftStatus = "pending_approval" | "sending" | "sent" | "discarded";
export type DraftKind = "market_report" | "listing_alert" | "property_summary" | "recommendation_digest" | "general";

export interface EmailDraft {
  id: string;
  kind: DraftKind;
  to: string;
  subject: string;
  text: string; // plain-text body
  html: string; // HTML body (escaped text, or a template's HTML)
  status: DraftStatus;
  approvalCode: string;
  createdAt: string;
  sentAt: string | null;
  lastError: string | null;
}

export interface DraftStore {
  get(id: string): Promise<EmailDraft | null>;
  save(draft: EmailDraft): Promise<void>;
  list(): Promise<EmailDraft[]>;
}

/** Anything that can deliver one message. Live: nodemailer (see transport.ts). Tests: a fake. */
export interface MailTransport {
  sendMail(msg: { from: string; to: string; subject: string; text: string; html: string }): Promise<unknown>;
}

const checkId = (id: string) => {
  const s = String(id ?? "").trim();
  if (!/^d_[a-f0-9]{12}$/.test(s)) throw new Error("Unknown draft ID.");
  return s;
};

export function memoryDraftStore(): DraftStore {
  const drafts = new Map<string, EmailDraft>();
  return {
    async get(id) {
      const d = drafts.get(id);
      return d ? structuredClone(d) : null;
    },
    async save(d) {
      drafts.set(d.id, structuredClone(d));
    },
    async list() {
      return [...drafts.values()].map((d) => structuredClone(d));
    },
  };
}

export function fileDraftStore(dir = DRAFT_DIR): DraftStore {
  return {
    async get(id) {
      try {
        return JSON.parse(await readFile(join(dir, `${checkId(id)}.json`), "utf8")) as EmailDraft;
      } catch {
        return null;
      }
    },
    async save(d) {
      await mkdir(dir, { recursive: true });
      await writeFile(join(dir, `${checkId(d.id)}.json`), JSON.stringify(d, null, 2));
    },
    async list() {
      const files = await readdir(dir).catch(() => [] as string[]);
      const drafts = await Promise.all(files.filter((f) => f.endsWith(".json")).map((f) => readFile(join(dir, f), "utf8")));
      return drafts.map((d) => JSON.parse(d) as EmailDraft).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    },
  };
}

export function textToHtml(text: string): string {
  return `<div style="font-family:Arial,sans-serif;white-space:pre-wrap">${escapeHtml(text)}</div>`;
}

export interface DraftInput {
  to: string;
  subject: string;
  text: string;
  html?: string; // from a template; otherwise built from the text
  kind?: DraftKind;
  now?: Date;
}

/** Handbook draftEmail(): saves a draft for review. Never sends. */
export async function draftEmail(store: DraftStore, input: DraftInput): Promise<{ draft: EmailDraft; status: "pending_approval"; preview: string }> {
  const text = checkBody(input.text);
  const draft: EmailDraft = {
    id: `d_${randomBytes(6).toString("hex")}`,
    kind: input.kind ?? "general",
    to: checkAddress(input.to),
    subject: checkSubject(input.subject),
    text,
    html: input.html ? checkBody(input.html) : textToHtml(text),
    status: "pending_approval",
    approvalCode: Array.from({ length: 6 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join(""),
    createdAt: (input.now ?? new Date()).toISOString(),
    sentAt: null,
    lastError: null,
  };
  await store.save(draft);
  return { draft, status: "pending_approval", preview: previewMarkdown(draft) };
}

export function previewMarkdown(d: EmailDraft): string {
  return [
    "### Email draft — NOT SENT, waiting for your approval",
    `**Draft:** ${d.id}`,
    `**To:** ${d.to}`,
    `**Subject:** ${d.subject}`,
    "```text\n" + d.text + "\n```",
    `To send it, reply: **approve ${d.id} ${d.approvalCode}**. To cancel: **discard ${d.id}**.`,
  ].join("\n\n");
}

function sameCode(a: string, b: string): boolean {
  const x = Buffer.from(String(a ?? "").trim().toUpperCase());
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** Handbook sendApprovedEmail(): sends one pending draft, only with its approval code. */
export async function sendApprovedEmail(
  store: DraftStore,
  transport: MailTransport,
  input: { id: string; approvalCode: string; from: string; now?: Date },
): Promise<EmailDraft> {
  const draft = await store.get(checkId(input.id));
  if (!draft) throw new Error("Unknown draft ID.");
  if (draft.status === "sent") throw new Error("This draft was already sent.");
  if (draft.status === "discarded") throw new Error("This draft was discarded.");
  if (draft.status === "sending") throw new Error("This draft is already being sent.");
  if (!sameCode(input.approvalCode, draft.approvalCode)) throw new Error("Approval code doesn't match this draft. Nothing was sent.");
  const now = input.now ?? new Date();
  if (now.getTime() - Date.parse(draft.createdAt) > DRAFT_TTL_MS) {
    throw new Error("This draft is more than 72 hours old. Make a new draft and review it again.");
  }
  const from = checkAddress(input.from);

  // Mark it before sending, so a second approval can't send it twice.
  await store.save({ ...draft, status: "sending" });
  try {
    await transport.sendMail({ from, to: draft.to, subject: draft.subject, text: draft.text, html: draft.html });
  } catch (err) {
    const message = redactSecrets(err instanceof Error ? err.message : String(err));
    await store.save({ ...draft, status: "pending_approval", lastError: message });
    throw new Error(`Sending failed: ${message}`);
  }
  const sent: EmailDraft = { ...draft, status: "sent", sentAt: now.toISOString(), lastError: null };
  await store.save(sent);
  return sent;
}

export async function discardDraft(store: DraftStore, id: string): Promise<EmailDraft> {
  const draft = await store.get(checkId(id));
  if (!draft) throw new Error("Unknown draft ID.");
  if (draft.status === "sent") throw new Error("This draft was already sent.");
  const discarded: EmailDraft = { ...draft, status: "discarded" };
  await store.save(discarded);
  return discarded;
}
