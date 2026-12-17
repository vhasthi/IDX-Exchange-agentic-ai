// Week 8: build and save the RAG index (handbook index_documents()).
//
// Sources are Markdown/text files under knowledge/ (committed: glossary, field
// definitions, schema reference) and data/knowledge/ (git-ignored: market summaries
// generated from the MLS data by the Week 5 agent). Each file is one document; its
// title is its first "# " heading, or the file name.
//
// The index is a JSON file (data/rag-index.json) rather than a MySQL table: it holds a
// few hundred chunks, the documents aren't MLS rows, and the assistant then works
// without a database. Changes from the handbook:
// - Chunks are embedded in batches (one API call per 100 chunks, not one per chunk).
// - Each chunk is embedded together with its document title, so a chunk from the
//   california_sold field list still "knows" it is about california_sold.
// - Re-indexing reuses the embedding of any chunk whose text didn't change.

import { readdir, readFile, mkdir, writeFile } from "node:fs/promises";
import { basename, dirname, extname, join, relative } from "node:path";
import { fromBlob, textHash, toBlob, type Embedder } from "../semanticSearch/embeddings.js";
import { chunkText, CHUNK_OVERLAP, CHUNK_SIZE } from "./chunk.js";

export const KNOWLEDGE_DIRS = ["knowledge", "data/knowledge"];
export const INDEX_PATH = "data/rag-index.json";
const EXTENSIONS = new Set([".md", ".txt"]);

export interface SourceDoc {
  title: string;
  path: string; // relative to the project root
  content: string;
}

export interface IndexedChunk {
  id: string; // path#n
  source: string; // document title
  path: string;
  chunk: string;
  hash: string; // of model + embedded text, for re-use on the next index run
  embedding: Float32Array;
}

export interface RagIndex {
  model: string;
  chunkSize: number;
  overlap: number;
  createdAt: string;
  chunks: IndexedChunk[];
}

export function docTitle(content: string, path: string): string {
  return content.match(/^#\s+(.+)$/m)?.[1].trim() || basename(path, extname(path));
}

async function listFiles(dir: string): Promise<string[]> {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return []; // a missing folder (e.g. no market summaries yet) is fine
  }
  const out: string[] = [];
  for (const e of entries) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...(await listFiles(p)));
    else if (EXTENSIONS.has(extname(e.name).toLowerCase()) && e.name.toLowerCase() !== "readme.md") out.push(p);
  }
  return out.sort();
}

export async function loadDocuments(root = ".", dirs = KNOWLEDGE_DIRS): Promise<SourceDoc[]> {
  const docs: SourceDoc[] = [];
  for (const dir of dirs) {
    for (const file of await listFiles(join(root, dir))) {
      const content = (await readFile(file, "utf8")).replace(/\r\n/g, "\n").trim();
      if (!content) continue;
      const path = relative(root, file);
      docs.push({ title: docTitle(content, path), path, content });
    }
  }
  return docs;
}

/** The text that is embedded for a chunk: its document title plus the chunk. */
export const embedText = (source: string, chunk: string) => `${source}\n${chunk}`;

export interface IndexStats {
  documents: number;
  chunks: number;
  embedded: number; // sent to the API
  reused: number; // unchanged since the previous index
}

export async function indexDocuments(
  docs: SourceDoc[],
  embedder: Embedder,
  previous: RagIndex | null = null,
  options: { chunkSize?: number; overlap?: number } = {},
): Promise<{ index: RagIndex; stats: IndexStats }> {
  const chunkSize = options.chunkSize ?? CHUNK_SIZE;
  const overlap = options.overlap ?? CHUNK_OVERLAP;
  const old = new Map((previous?.chunks ?? []).map((c) => [c.hash, c.embedding]));

  const pending = docs.flatMap((doc) =>
    chunkText(doc.content, chunkSize, overlap).map((chunk, i) => {
      const text = embedText(doc.title, chunk);
      return { id: `${doc.path}#${i}`, source: doc.title, path: doc.path, chunk, text, hash: textHash(`${embedder.model}\n${text}`) };
    }),
  );
  const todo = pending.filter((p) => !old.has(p.hash));
  const vectors = todo.length ? await embedder.embed(todo.map((t) => t.text)) : [];
  const fresh = new Map(todo.map((t, i) => [t.hash, Float32Array.from(vectors[i])]));

  const chunks: IndexedChunk[] = pending.map(({ text: _text, ...p }) => ({ ...p, embedding: fresh.get(p.hash) ?? old.get(p.hash)! }));
  return {
    index: { model: embedder.model, chunkSize, overlap, createdAt: new Date().toISOString(), chunks },
    stats: { documents: docs.length, chunks: chunks.length, embedded: todo.length, reused: chunks.length - todo.length },
  };
}

// ---------- save / load (vectors as base64 float32: ~4x smaller than JSON numbers) ----------

export async function saveIndex(index: RagIndex, path = INDEX_PATH): Promise<void> {
  const json = {
    ...index,
    chunks: index.chunks.map((c) => ({ ...c, embedding: toBlob([...c.embedding]).toString("base64") })),
  };
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, JSON.stringify(json));
}

export async function loadIndex(path = INDEX_PATH): Promise<RagIndex | null> {
  let raw: string;
  try {
    raw = await readFile(path, "utf8");
  } catch {
    return null;
  }
  const json = JSON.parse(raw) as Omit<RagIndex, "chunks"> & { chunks: (Omit<IndexedChunk, "embedding"> & { embedding: string })[] };
  return { ...json, chunks: json.chunks.map((c) => ({ ...c, embedding: fromBlob(Buffer.from(c.embedding, "base64")) })) };
}
