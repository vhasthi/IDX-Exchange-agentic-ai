// Week 9: decide which agent(s) a query needs (handbook classifyIntent()).
//
// The handbook returns one label, with "mixed" meaning search + market. Here a query is
// split into clauses ("Find me affordable homes in Pasadena" | "tell me whether prices
// are rising"), each clause is matched to one agent, and the result is a plan: the
// list of agent tasks plus the overall intent. That lets "mixed" be any combination,
// e.g. search + email draft, or a definition plus market stats.
//
// Rules rather than an LLM: free, instant, deterministic and testable, and the query
// words that matter here ("similar", "mean", "trend", "email") are easy to spot.
//
// Context carries across clauses: the market clause above has no city, so it gets
// "Pasadena" from the search clause. (The Week 2 parser alone would read the whole
// query's city as "Pasadena and tell me whether prices are rising".)

import { parsePropertyQuery } from "../propertySearch/parsePropertyQuery.js";

export type AgentName = "propertySearchAgent" | "marketStatsAgent" | "recommendationAgent" | "ragAgent" | "emailDraftAgent";
export type Intent = "search" | "market" | "recommend" | "knowledge" | "email" | "mixed" | "unknown";

export const AGENT_INTENT: Record<AgentName, Exclude<Intent, "mixed" | "unknown">> = {
  propertySearchAgent: "search",
  marketStatsAgent: "market",
  recommendationAgent: "recommend",
  ragAgent: "knowledge",
  emailDraftAgent: "email",
};

export interface AgentTask {
  agent: AgentName;
  query: string; // the clause this agent handles
  city: string | null; // from the clause, or carried over from another clause
}

export interface IntentPlan {
  intent: Intent;
  tasks: AgentTask[];
}

const KNOWLEDGE =
  /\b(what does .+ (mean|stand for)|meaning of|define|definition|stand for|explain|what (columns|fields)|which (columns|fields)|columns? (are )?in|fields? (are )?in|difference between)\b/i;
const WHAT_IS_A = /^\s*(what|who)('s| is| are) (an? |the term )/i;
const RECOMMEND = /\b(similar|more like|like (this|that|the (first|second|third|last|\w+ one))|homes like|recommend\w*|suggest\w*|alternatives? to)\b/i;
const EMAIL = /\b(e-?mail|draft|write (up|me|an?)|compose|send (it|this|that|them|to)|share (it|this|them) with)\b/i;
const MARKET =
  /\b(market|trends?|rising|falling|increasing|decreasing|going (up|down)|appreciat\w*|price per (sq|square)|median|average (price|sale)|typical price|days on market|\bdom\b|inventory|months? of supply|good time to (buy|sell)|buyer'?s|seller'?s|list[- ]to[- ](close|sale)|over asking|under asking|yoy|year over year|prices? (are|have been|in)|home values)\b/i;
const SEARCH =
  /\b(find|show|search|looking for|look for|list|get me|homes?|houses?|condos?|townhomes?|townhouses?|properties|property|listings?|for sale|places?|\d+[\s-]*(bed|br|bedroom)s?|under \$)\b/i;

// Splits "X and tell me Y", "X. Also Y", "X, then Y": a conjunction followed by a new verb.
const CLAUSE_BREAK =
  /\s*(?:[.;!?]+\s+|,?\s+(?:and|also|then|plus)\s+(?=(?:also\s+|then\s+)?(?:tell|show|find|give|get|what|how|is|are|whether|draft|e-?mail|write|send|compose|recommend|suggest|explain|define|let me|check|search|look|compare|list|share)\b))/i;

export function splitClauses(query: string): string[] {
  return query
    .split(CLAUSE_BREAK)
    .map((c) => c.trim().replace(/^(also|then|plus)\s+/i, "").replace(/[.!]+$/, ""))
    .filter(Boolean);
}

/** Which agent one clause is for, or null if none fits. */
export function classifyClause(clause: string): AgentName | null {
  if (EMAIL.test(clause)) return "emailDraftAgent";
  if (KNOWLEDGE.test(clause)) return "ragAgent";
  if (RECOMMEND.test(clause)) return "recommendationAgent";
  // "What is a list-to-close ratio?" is a definition; "What is a good price in Irvine?" is market.
  if (WHAT_IS_A.test(clause) && !clauseCity(clause)) return "ragAgent";
  const market = MARKET.test(clause);
  const search = SEARCH.test(clause);
  if (market && !/\b(find|show|search|looking for|list|get me)\b/i.test(clause)) return "marketStatsAgent";
  if (search) return "propertySearchAgent";
  if (market) return "marketStatsAgent";
  return null;
}

const NOT_A_CITY = new Set(["the", "my", "this", "that", "general", "california", "ca", "the market", "a"]);

export function clauseCity(clause: string): string | null {
  const city = parsePropertyQuery(clause).city?.replace(/\s+(by|vs|versus|compared|right|now|today|this)\b.*$/i, "").trim();
  return city && !NOT_A_CITY.has(city.toLowerCase()) ? city : null;
}

/** Plan for a query: one task per clause an agent can handle, in query order. */
export async function classifyIntent(query: string): Promise<IntentPlan> {
  const clauses = splitClauses(query);
  const found = clauses
    .map((clause) => ({ clause, agent: classifyClause(clause), city: clauseCity(clause) }))
    .filter((c): c is { clause: string; agent: AgentName; city: string | null } => c.agent !== null);
  // The first city mentioned anywhere fills in clauses that don't name one.
  const sharedCity = found.find((c) => c.city)?.city ?? null;

  // One task per agent: two search clauses in one query become one search.
  const tasks: AgentTask[] = [];
  for (const f of found) {
    const existing = tasks.find((t) => t.agent === f.agent);
    if (existing) existing.query = `${existing.query}; ${f.clause}`;
    else tasks.push({ agent: f.agent, query: f.clause, city: f.city ?? sharedCity });
  }

  const intent: Intent = !tasks.length ? "unknown" : tasks.length > 1 ? "mixed" : AGENT_INTENT[tasks[0].agent];
  return { intent, tasks };
}
