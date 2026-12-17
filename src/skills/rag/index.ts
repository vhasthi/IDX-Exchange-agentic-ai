// Week 8 skill entry point: document-aware RAG assistant.
//
// Answers questions about real estate terms, MLS field definitions and market
// conditions from indexed source documents (handbook retrieve() + rag_answer()).
// Changes from the handbook:
// - Each retrieved chunk is labelled with its source, and the model is told to cite
//   sources and to say it doesn't know when the context doesn't answer the question,
//   instead of only "answer using only the context below".
// - Chunks scoring below a minimum similarity are dropped, and with nothing relevant
//   the model isn't called at all.
// - Scores come from one dot product per chunk on normalized vectors, not a per-row
//   sklearn cosine_similarity call.
// - The chat model is an interface, so tests run without OpenAI.

import OpenAI from "openai";
import { cleanText, normalize, type Embedder } from "../semanticSearch/embeddings.js";
import type { IndexedChunk, RagIndex } from "./store.js";

export const DEFAULT_CHAT_MODEL = "gpt-4o-mini";
export const DEFAULT_TOP_K = 4;
export const MAX_TOP_K = 12;
export const DEFAULT_MIN_SCORE = 0.2;

/** Anything that turns a prompt into an answer. Tests use a fake; the app uses OpenAI. */
export interface ChatModel {
  model: string;
  complete(system: string, user: string): Promise<string>;
}

export function openAiChat(model = process.env.OPENAI_CHAT_MODEL || DEFAULT_CHAT_MODEL): ChatModel {
  if (!process.env.OPENAI_API_KEY) throw new Error("Missing OPENAI_API_KEY. Add it to .env (see .env.example).");
  const client = new OpenAI();
  return {
    model,
    async complete(system, user) {
      const resp = await client.chat.completions.create({
        model,
        temperature: 0,
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
      });
      return resp.choices[0]?.message?.content?.trim() ?? "";
    },
  };
}

export interface RetrievedChunk {
  id: string;
  source: string;
  path: string;
  chunk: string;
  score: number; // cosine similarity to the question
}

/** Handbook retrieve(): top-k chunks by cosine similarity to the question vector. */
export function retrieve(queryVec: ArrayLike<number>, chunks: IndexedChunk[], topK = DEFAULT_TOP_K, minScore = 0): RetrievedChunk[] {
  const q = normalize(queryVec);
  const scored: RetrievedChunk[] = [];
  for (const c of chunks) {
    if (c.embedding.length !== q.length) continue; // indexed with a different model
    const v = normalize(c.embedding);
    let dot = 0;
    for (let i = 0; i < q.length; i++) dot += q[i] * v[i];
    if (dot >= minScore) scored.push({ id: c.id, source: c.source, path: c.path, chunk: c.chunk, score: dot });
  }
  scored.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
  return scored.slice(0, topK);
}

export const SYSTEM_PROMPT =
  "You are a real estate data assistant for IDX Exchange. Answer the question using only the numbered " +
  "context passages. Cite the passages you used like [1] or [2]. If the passages don't contain the answer, " +
  'say "I couldn\'t find that in the indexed documents." and don\'t guess. When asked about database ' +
  "columns, give the exact column names from the context.";

export function buildPrompt(question: string, chunks: RetrievedChunk[]): string {
  const context = chunks.map((c, i) => `[${i + 1}] Source: ${c.source}\n${c.chunk}`).join("\n\n");
  return `Context:\n\n${context}\n\nQuestion: ${question}`;
}

export interface RagInput {
  question: string;
  topK?: number;
  minScore?: number;
}

export interface RagOutput {
  question: string;
  answer: string;
  grounded: boolean; // false when nothing relevant was retrieved and the model wasn't called
  sources: RetrievedChunk[];
  model: { embedding: string; chat: string };
  markdown: string;
}

export const NOT_FOUND = "I couldn't find that in the indexed documents.";

/** Handbook rag_answer(). */
export async function ragAnswer(index: RagIndex, embedder: Embedder, chat: ChatModel, input: RagInput): Promise<RagOutput> {
  const question = cleanText(input.question ?? "");
  if (!question) throw new Error("Ask a question.");
  const topK = input.topK ?? DEFAULT_TOP_K;
  if (!Number.isInteger(topK) || topK < 1 || topK > MAX_TOP_K) throw new Error(`topK must be 1–${MAX_TOP_K}`);
  if (!index.chunks.length) throw new Error("The RAG index is empty. Run `npm run rag-index` first.");
  if (embedder.model !== index.model) {
    throw new Error(`The index was built with ${index.model} but the embedder is ${embedder.model}. Re-run \`npm run rag-index\`.`);
  }

  const [queryVec] = await embedder.embed([question]);
  const sources = retrieve(queryVec, index.chunks, topK, input.minScore ?? DEFAULT_MIN_SCORE).map((s) => ({
    ...s,
    score: Math.round(s.score * 1000) / 1000,
  }));
  const answer = sources.length ? await chat.complete(SYSTEM_PROMPT, buildPrompt(question, sources)) : NOT_FOUND;

  const out: RagOutput = {
    question,
    answer: answer || NOT_FOUND,
    grounded: sources.length > 0,
    sources,
    model: { embedding: embedder.model, chat: chat.model },
    markdown: "",
  };
  out.markdown = formatMarkdown(out);
  return out;
}

export function formatMarkdown(out: RagOutput): string {
  const lines = [`### ${out.question}`, out.answer];
  if (out.sources.length) {
    lines.push(
      "**Sources**\n" +
        out.sources.map((s, i) => `[${i + 1}] ${s.source} (\`${s.path}\`, similarity ${s.score.toFixed(3)})`).join("\n"),
    );
  }
  return lines.join("\n\n");
}
