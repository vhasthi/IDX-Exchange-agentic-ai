// Week 9: per-user conversation memory (handbook getSession()).
//
// "Show me more like the first one" only works if the orchestrator remembers what it
// showed last time. OpenClaw runs each question as a new process, so sessions are
// saved as small JSON files under data/sessions/ (git-ignored); tests use the memory
// store. File names are a hash of the user ID, so IDs never become paths.

import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

export const SESSION_DIR = "data/sessions";
const MAX_RESULTS = 50;

export interface Session {
  userId: string;
  lastResults: string[]; // listing IDs from the last search or recommendation, in display order
  lastCity: string | null;
  lastSummary: { title: string; markdown: string } | null; // what the email agent drafts from
  updatedAt: string | null;
}

export interface SessionStore {
  get(userId: string): Promise<Session>;
  save(session: Session): Promise<void>;
}

export function checkUserId(userId: string): string {
  const id = String(userId ?? "").trim();
  if (!/^[\w.@+-]{1,128}$/.test(id)) throw new Error("userId must be 1–128 letters, digits or . _ @ + -");
  return id;
}

export const emptySession = (userId: string): Session => ({
  userId,
  lastResults: [],
  lastCity: null,
  lastSummary: null,
  updatedAt: null,
});

function clean(s: Session): Session {
  return { ...s, lastResults: s.lastResults.slice(0, MAX_RESULTS), updatedAt: new Date().toISOString() };
}

export function memorySessionStore(): SessionStore {
  const sessions = new Map<string, Session>();
  return {
    async get(userId) {
      const id = checkUserId(userId);
      return structuredClone(sessions.get(id) ?? emptySession(id));
    },
    async save(session) {
      sessions.set(checkUserId(session.userId), structuredClone(clean(session)));
    },
  };
}

export function fileSessionStore(dir = SESSION_DIR): SessionStore {
  const path = (userId: string) => join(dir, `${createHash("sha256").update(checkUserId(userId)).digest("hex").slice(0, 32)}.json`);
  return {
    async get(userId) {
      const id = checkUserId(userId);
      try {
        return { ...emptySession(id), ...(JSON.parse(await readFile(path(id), "utf8")) as Partial<Session>), userId: id };
      } catch {
        return emptySession(id); // no session yet, or an unreadable file: start fresh
      }
    },
    async save(session) {
      await mkdir(dir, { recursive: true });
      await writeFile(path(session.userId), JSON.stringify(clean(session), null, 2));
    },
  };
}
