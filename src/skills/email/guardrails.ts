// Week 11 safety guardrails shared by the email agent (and usable anywhere else).
//
// Handbook rules this file enforces in code:
// - Never expose credentials in logs: redactSecrets() scrubs every secret from .env
//   out of any text before it is printed.
// - No bulk export: MAX_RESULT_ROWS is the cap every query path uses (50).
// - Outbound email goes to exactly one valid address, with no header injection.

export const MAX_RESULT_ROWS = 50;
export const MAX_SUBJECT_CHARS = 200;
export const MAX_BODY_CHARS = 100_000;

/** .env keys whose values must never appear in output or logs. */
export const SECRET_KEYS = ["EMAIL_PASSWORD", "MYSQL_PASSWORD", "OPENAI_API_KEY"];

export function redactSecrets(text: string, env: Record<string, string | undefined> = process.env): string {
  let out = text;
  for (const key of SECRET_KEYS) {
    const value = env[key];
    if (value && value.length >= 4) out = out.split(value).join("[redacted]");
  }
  // Anything shaped like an API key, even if it isn't the one in .env.
  return out.replace(/\bsk-[A-Za-z0-9_-]{16,}\b/g, "[redacted]");
}

/** One plain address only: no display names, lists, or CR/LF that could add headers. */
export function checkAddress(to: string): string {
  const addr = String(to ?? "").trim();
  if (!/^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(addr) || addr.length > 254) {
    throw new Error("Give one valid email address for the recipient.");
  }
  return addr.toLowerCase();
}

export function checkSubject(subject: string): string {
  const s = String(subject ?? "").trim();
  if (!s) throw new Error("The email needs a subject.");
  if (/[\r\n]/.test(s)) throw new Error("The subject can't contain line breaks.");
  if (s.length > MAX_SUBJECT_CHARS) throw new Error(`The subject must be under ${MAX_SUBJECT_CHARS} characters.`);
  return s;
}

export function checkBody(body: string): string {
  const b = String(body ?? "").trim();
  if (!b) throw new Error("The email body is empty.");
  if (b.length > MAX_BODY_CHARS) throw new Error("The email body is too long.");
  return b;
}

export function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}
