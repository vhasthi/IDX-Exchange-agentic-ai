import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Embedder } from "../src/skills/semanticSearch/embeddings.js";
import { chunkText } from "../src/skills/rag/chunk.js";
import { docTitle, indexDocuments, loadDocuments, loadIndex, saveIndex, type SourceDoc } from "../src/skills/rag/store.js";
import { buildPrompt, NOT_FOUND, ragAnswer, retrieve, type ChatModel } from "../src/skills/rag/index.js";

// Stand-in for OpenAI embeddings: a hashed bag of words, so texts sharing rare words are
// close. Good enough to check that the right document comes back for each question.
const STOP = new Set("a an and are as at be by does for from how in is it of on or the this to what which with".split(" "));
function fakeEmbedder(model = "fake-embedding"): Embedder & { calls: string[][] } {
  const calls: string[][] = [];
  return {
    model,
    calls,
    async embed(texts) {
      calls.push(texts);
      return texts.map((t) => {
        const v = new Array(512).fill(0);
        for (const w of t.toLowerCase().split(/[^a-z0-9_-]+/)) {
          if (!w || STOP.has(w)) continue;
          let h = 0;
          for (const ch of w) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
          v[h % 512] += 1;
        }
        v[511] += 0.01;
        return v;
      });
    },
  };
}

function fakeChat(reply = "Grounded answer [1]."): ChatModel & { prompts: string[] } {
  const prompts: string[] = [];
  return {
    model: "fake-chat",
    prompts,
    async complete(_system, user) {
      prompts.push(user);
      return reply;
    },
  };
}

// ---------- chunking ----------

test("chunks are at most chunk_size, overlap, and cover the whole text", () => {
  const text = Array.from({ length: 300 }, (_, i) => `word${i}`).join(" ");
  const chunks = chunkText(text, 600, 100);
  assert.ok(chunks.length > 1);
  assert.ok(chunks.every((c) => c.length <= 600));
  assert.ok(chunks[0].startsWith("word0") && chunks.at(-1)!.endsWith("word299"));
  for (let i = 1; i < chunks.length; i++) {
    const firstWord = chunks[i].split(" ")[1]; // the first may be a partial word
    assert.ok(chunks[i - 1].includes(firstWord), "consecutive chunks overlap");
  }
  assert.ok(!chunks.some((c) => /\bword\d+ord/.test(c)));
  assert.deepEqual(chunkText("short", 600, 100), ["short"]);
  assert.deepEqual(chunkText(""), []);
  assert.throws(() => chunkText("x", 100, 100)); // would loop forever in the handbook
});

test("document title is the first heading, else the file name", () => {
  assert.equal(docTitle("intro\n# Glossary\n## DOM", "knowledge/x.md"), "Glossary");
  assert.equal(docTitle("no heading", "knowledge/notes.txt"), "notes");
});

// ---------- indexing ----------

const DOCS: SourceDoc[] = [
  { title: "Glossary", path: "a.md", content: "DOM means days on market. ".repeat(40) },
  { title: "Fields", path: "b.md", content: "ClosePrice is the sale price." },
];

test("indexing embeds chunks in one batch and reuses unchanged ones", async () => {
  const embedder = fakeEmbedder();
  const first = await indexDocuments(DOCS, embedder);
  assert.equal(embedder.calls.length, 1);
  assert.equal(first.stats.embedded, first.stats.chunks);
  assert.ok(embedder.calls[0][0].startsWith("Glossary\n"), "title is embedded with the chunk");

  const changed = [DOCS[0], { ...DOCS[1], content: "ClosePrice is the final sale price." }];
  const second = await indexDocuments(changed, embedder, first.index);
  assert.equal(second.stats.embedded, 1);
  assert.equal(second.stats.reused, second.stats.chunks - 1);

  const otherModel = await indexDocuments(DOCS, fakeEmbedder("other"), first.index);
  assert.equal(otherModel.stats.reused, 0, "a different model never reuses vectors");
});

test("the index round-trips through its JSON file", async () => {
  const dir = await mkdtemp(join(tmpdir(), "rag-"));
  try {
    const { index } = await indexDocuments(DOCS, fakeEmbedder());
    const path = join(dir, "index.json");
    await saveIndex(index, path);
    const loaded = await loadIndex(path);
    assert.equal(loaded!.chunks.length, index.chunks.length);
    assert.deepEqual([...loaded!.chunks[0].embedding], [...index.chunks[0].embedding]);
    assert.equal(await loadIndex(join(dir, "missing.json")), null);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

// ---------- retrieval and answers ----------

test("retrieve returns top-k by cosine and skips wrong-size vectors", () => {
  const chunk = (id: string, embedding: number[]) => ({ id, source: id, path: id, chunk: id, hash: id, embedding: Float32Array.from(embedding) });
  const got = retrieve([1, 0], [chunk("a", [0, 1]), chunk("b", [3, 1]), chunk("c", [1, 1]), chunk("d", [1, 0, 0])], 2);
  assert.deepEqual(got.map((g) => g.id), ["b", "c"]);
  assert.deepEqual(retrieve([1, 0], [chunk("a", [0, 1])], 4, 0.5), []);
});

test("the prompt numbers each passage with its source", () => {
  const p = buildPrompt("What is DOM?", [{ id: "x", source: "Glossary", path: "g.md", chunk: "DOM = days on market", score: 0.9 }]);
  assert.match(p, /\[1\] Source: Glossary\nDOM = days on market/);
  assert.match(p, /Question: What is DOM\?$/);
});

test("the three handbook questions retrieve the right documents from knowledge/", async () => {
  const embedder = fakeEmbedder();
  const { index } = await indexDocuments(await loadDocuments(".", ["knowledge"]), embedder);
  const cases = [
    { q: "What does DOM mean?", source: "Real Estate Data Glossary", text: "Days on Market" },
    { q: "What columns are in california_sold?", source: "california_sold Table: RESO / Trestle Field Definitions", text: "BedroomsTotal" },
    { q: "What is a list-to-close ratio?", source: "Real Estate Data Glossary", text: "ClosePrice ÷ ListPrice" },
  ];
  for (const c of cases) {
    const chat = fakeChat();
    const out = await ragAnswer(index, embedder, chat, { question: c.q, minScore: 0 });
    assert.equal(out.sources[0].source, c.source, c.q);
    assert.ok(out.sources.some((s) => s.chunk.includes(c.text)), `${c.q} → passage with "${c.text}"`);
    assert.equal(chat.prompts.length, 1);
    assert.match(out.markdown, /\*\*Sources\*\*/);
  }
});

test("nothing relevant: no model call and a not-found answer", async () => {
  const embedder = fakeEmbedder();
  const { index } = await indexDocuments(DOCS, embedder);
  const chat = fakeChat();
  const out = await ragAnswer(index, embedder, chat, { question: "zebra migration patterns", minScore: 0.2 });
  assert.equal(out.grounded, false);
  assert.equal(out.answer, NOT_FOUND);
  assert.equal(chat.prompts.length, 0);
  await assert.rejects(ragAnswer(index, fakeEmbedder("other"), chat, { question: "DOM?" }), /Re-run/);
  await assert.rejects(ragAnswer(index, embedder, chat, { question: "  " }));
  await assert.rejects(ragAnswer(index, embedder, chat, { question: "DOM?", topK: 99 }));
});
