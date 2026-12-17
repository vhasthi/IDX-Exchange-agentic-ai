// Week 8: split documents into overlapping chunks for the RAG index.
//
// Handbook chunk_text(): fixed 600-character windows with 100 characters of overlap.
// Changes from the handbook:
// - A window ends at the last space or newline before the limit (when there is one in
//   the second half), so chunks don't cut words like "DaysOnMa | rket" in half.
// - overlap >= chunk_size is rejected; in the handbook it loops forever.
// - The final window isn't repeated: once a chunk reaches the end of the text we stop,
//   instead of emitting a last chunk that is entirely overlap.

export const CHUNK_SIZE = 600;
export const CHUNK_OVERLAP = 100;

export function chunkText(text: string, chunkSize = CHUNK_SIZE, overlap = CHUNK_OVERLAP): string[] {
  if (!Number.isInteger(chunkSize) || chunkSize < 1) throw new Error("chunkSize must be a positive whole number");
  if (!Number.isInteger(overlap) || overlap < 0 || overlap >= chunkSize) {
    throw new Error("overlap must be a whole number from 0 to chunkSize − 1");
  }
  const chunks: string[] = [];
  let start = 0;
  while (start < text.length) {
    let end = Math.min(start + chunkSize, text.length);
    if (end < text.length) {
      const brk = Math.max(text.lastIndexOf(" ", end), text.lastIndexOf("\n", end));
      if (brk > start + chunkSize / 2) end = brk;
    }
    const chunk = text.slice(start, end).trim();
    if (chunk) chunks.push(chunk);
    if (end >= text.length) break;
    start = Math.max(end - overlap, start + 1);
  }
  return chunks;
}
