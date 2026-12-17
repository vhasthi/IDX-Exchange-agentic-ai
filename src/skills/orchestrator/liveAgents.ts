// Week 9: the real agent registry, wired to MySQL and OpenAI. Connections are opened
// only when an agent needs them: a definition question never touches MySQL, and a
// listing search never loads the RAG index.

import type { Pool } from "mysql2/promise";
import { createPool } from "../../db.js";
import { runMarketStats } from "../marketStats/index.js";
import { runPropertySearch } from "../propertySearch/index.js";
import { recommend } from "../recommendations/index.js";
import { openAiChat, ragAnswer } from "../rag/index.js";
import { loadIndex } from "../rag/store.js";
import { openAiEmbedder } from "../semanticSearch/embeddings.js";
import type { AgentRegistry } from "./index.js";

export function liveAgents(): AgentRegistry & { close(): Promise<void> } {
  let pool: Pool | null = null;
  const db = () => (pool ??= createPool());

  return {
    propertySearchAgent: (input) => runPropertySearch(db(), { limit: 5, ...input }),
    marketStatsAgent: (input) => runMarketStats(db(), input),
    recommendationAgent: (listingId) => recommend(db(), listingId),
    async ragAgent(question) {
      const index = await loadIndex();
      if (!index) throw new Error("No RAG index yet. Run `npm run rag-index` first.");
      return ragAnswer(index, openAiEmbedder(index.model), openAiChat(), { question });
    },
    async close() {
      if (pool) await pool.end();
    },
  };
}
