// Week 9 skill entry point: the orchestrator. One question in; it works out which of
// the five agents are needed, runs them (in parallel where they don't depend on each
// other), and merges their answers into one response.
//
// Changes from the handbook orchestrate():
// - "mixed" is any combination of agents, not only search + market (see classifyIntent).
// - Each agent gets its own clause of the question, plus the city from other clauses.
// - One agent failing doesn't fail the whole answer: the others still come back, with
//   a note about what went wrong (Promise.allSettled instead of Promise.all).
// - "More like the first one" uses the user's saved session; "find X and show me more
//   like the second one" uses this request's search results instead.
// - The email agent drafts from this request's results, or the last answer if none.
// - Agents are passed in, so tests run with fakes and no database or OpenAI.

import type { MarketStatsInput, MarketStatsOutput } from "../marketStats/index.js";
import type { PropertySearchInput, PropertySearchOutput } from "../propertySearch/index.js";
import type { RecommendOutput } from "../recommendations/index.js";
import type { RagOutput } from "../rag/index.js";
import { classifyIntent, type AgentName, type AgentTask, type Intent } from "./classifyIntent.js";
import { draftEmail, type DraftSection, type EmailDraft } from "./emailDraft.js";
import { checkUserId, type Session, type SessionStore } from "./session.js";

export interface AgentRegistry {
  propertySearchAgent(input: PropertySearchInput): Promise<PropertySearchOutput>;
  marketStatsAgent(input: MarketStatsInput): Promise<MarketStatsOutput>;
  recommendationAgent(listingId: string): Promise<RecommendOutput>;
  ragAgent(question: string): Promise<RagOutput>;
}

export interface OrchestratorDeps {
  agents: AgentRegistry;
  sessions: SessionStore;
}

type AgentResult = PropertySearchOutput | MarketStatsOutput | RecommendOutput | RagOutput | EmailDraft;

export interface TaskResult extends AgentTask {
  status: "ok" | "error";
  error?: string;
  result?: AgentResult;
  listingId?: string; // recommendation: which listing it was based on
}

export interface OrchestratorOutput {
  query: string;
  userId: string;
  intent: Intent;
  tasks: TaskResult[];
  response: string; // markdown for the user
}

export const MAX_QUERY_LENGTH = 1000;
export const HELP =
  "I'm not sure how to help with that. Try asking about properties (\"3-bed homes in Irvine under $1.5M\"), " +
  'market trends ("are prices rising in Pasadena?"), similar homes ("more like the first one"), real estate terms ' +
  '("what does DOM mean?"), or an email summary ("draft an email to my client").';

export const TITLES: Record<AgentName, string> = {
  propertySearchAgent: "Listings",
  marketStatsAgent: "Market update",
  recommendationAgent: "Similar homes",
  ragAgent: "Answer",
  emailDraftAgent: "Email draft",
};

const AFFORDABLE = /\b(affordable|cheap|cheapest|budget|inexpensive|low[- ]priced|starter|entry[- ]level)\b/i;
const FOLLOW_UP_PLACE = /\b(there|that (area|city)|same (area|city)|those areas?)\b/i;
const ORDINALS: Record<string, number> = { first: 0, second: 1, third: 2, fourth: 3, fifth: 4, sixth: 5, seventh: 6, eighth: 7, ninth: 8, tenth: 9 };

/** Which listing a recommendation request means: an explicit ID, else a position in `results`. */
export function pickListing(clause: string, results: string[]): string | null {
  const id = clause.match(/\b\d{6,20}\b/)?.[0];
  if (id) return id;
  if (!results.length) return null;
  const lower = clause.toLowerCase();
  if (/\blast (one|listing|home)\b/.test(lower)) return results[results.length - 1];
  const num = lower.match(/(?:#|number |no\.? ?)(\d{1,2})\b/)?.[1];
  const word = Object.keys(ORDINALS).find((w) => new RegExp(`\\b${w}\\b`).test(lower));
  const index = num ? Number(num) - 1 : word ? ORDINALS[word] : 0;
  return results[index] ?? null;
}

const message = (err: unknown) => (err instanceof Error ? err.message : String(err));

function sectionOf(t: TaskResult): DraftSection | null {
  if (t.status !== "ok" || !t.result || t.agent === "emailDraftAgent") return null;
  return { title: TITLES[t.agent], markdown: (t.result as { markdown: string }).markdown };
}

/** Handbook formatCombinedResponse(), for any number of agents. */
export function formatCombinedResponse(tasks: TaskResult[], notes: string[] = []): string {
  const parts = tasks.map((t) => {
    const body = t.status === "ok" ? (t.result as { markdown: string }).markdown : `_Couldn't get this part: ${t.error}_`;
    return tasks.length > 1 ? `## ${TITLES[t.agent]}\n\n${body}` : body;
  });
  return [...parts, ...notes.map((n) => `_${n}_`)].join("\n\n");
}

export async function orchestrate(query: string, userId: string, deps: OrchestratorDeps): Promise<OrchestratorOutput> {
  const q = String(query ?? "").trim();
  if (!q) throw new Error("Ask a question.");
  if (q.length > MAX_QUERY_LENGTH) throw new Error(`Questions must be under ${MAX_QUERY_LENGTH} characters.`);
  const user = checkUserId(userId);

  const plan = await classifyIntent(q);
  if (plan.intent === "unknown") return { query: q, userId: user, intent: "unknown", tasks: [], response: HELP };

  const session = await deps.sessions.get(user);
  const notes: string[] = [];
  const tasks: TaskResult[] = plan.tasks.map((t) => ({
    ...t,
    // "What about prices there?" → the city from the user's last question.
    city: t.city ?? (FOLLOW_UP_PLACE.test(t.query) ? session.lastCity : null),
    status: "ok",
  }));
  const { agents } = deps;
  const run = async (t: TaskResult, fn: () => Promise<AgentResult>) => {
    try {
      t.result = await fn();
    } catch (err) {
      t.status = "error";
      t.error = message(err);
    }
  };
  const search = tasks.find((t) => t.agent === "propertySearchAgent");
  const recommend = tasks.find((t) => t.agent === "recommendationAgent");
  // "Find condos in Irvine and show me more like the first one" needs this request's search first.
  const recommendWaitsForSearch = Boolean(search && recommend && !/\b\d{6,20}\b/.test(recommend.query));

  const runRecommend = (t: TaskResult, results: string[]) => {
    const id = pickListing(t.query, results);
    if (!id) {
      t.status = "error";
      t.error = "Which listing? Give a listing ID or MLS number, or search first and then ask for homes like one of the results.";
      return Promise.resolve();
    }
    t.listingId = id;
    return run(t, () => agents.recommendationAgent(id));
  };

  // Phase 1: independent agents, in parallel.
  await Promise.all(
    tasks.map((t) => {
      switch (t.agent) {
        case "propertySearchAgent": {
          const affordable = AFFORDABLE.test(t.query);
          if (affordable && !/under \$?\d/i.test(t.query)) notes.push("Sorted cheapest first. Add a budget (\"under $900k\") to narrow it down.");
          return run(t, () =>
            agents.propertySearchAgent({
              query: t.query,
              filters: t.city ? { city: t.city } : undefined,
              sort: affordable ? "price_asc" : undefined,
            }),
          );
        }
        case "marketStatsAgent":
          return run(t, () => agents.marketStatsAgent({ query: t.query, city: t.city ?? undefined }));
        case "ragAgent":
          return run(t, () => agents.ragAgent(t.query));
        case "recommendationAgent":
          return recommendWaitsForSearch ? Promise.resolve() : runRecommend(t, session.lastResults);
        default:
          return Promise.resolve(); // email runs last
      }
    }),
  );

  // Phase 2: recommendations based on this request's search results.
  if (recommend && recommendWaitsForSearch) {
    const ids = search?.status === "ok" ? listingIds(search) : [];
    await runRecommend(recommend, ids.length ? ids : session.lastResults);
  }

  // Phase 3: the email draft, from this request's results or the last answer.
  const email = tasks.find((t) => t.agent === "emailDraftAgent");
  const sections = tasks.map(sectionOf).filter((s): s is DraftSection => s !== null);
  if (email) {
    const from = sections.length ? sections : session.lastSummary ? [session.lastSummary] : [];
    if (!from.length) {
      email.status = "error";
      email.error = "There's nothing to email yet. Ask for listings or market stats first, or in the same message.";
    } else {
      email.result = draftEmail(email.query, from, email.city ?? session.lastCity);
    }
  }

  await deps.sessions.save(nextSession(session, tasks, sections));
  return { query: q, userId: user, intent: plan.intent, tasks, response: formatCombinedResponse(tasks, notes) };
}

function listingIds(t: TaskResult): string[] {
  if (t.status !== "ok" || !t.result) return [];
  if (t.agent === "propertySearchAgent") return ((t.result as PropertySearchOutput).active?.cards ?? []).map((c) => c.id);
  if (t.agent === "recommendationAgent") return (t.result as RecommendOutput).recommendations.map((r) => r.card.id);
  return [];
}

function nextSession(session: Session, tasks: TaskResult[], sections: DraftSection[]): Session {
  // The most recent list the user saw: recommendations if any, else search results.
  const rec = tasks.find((t) => t.agent === "recommendationAgent");
  const search = tasks.find((t) => t.agent === "propertySearchAgent");
  const ids = (rec && listingIds(rec).length ? listingIds(rec) : search ? listingIds(search) : []) as string[];
  return {
    ...session,
    lastResults: ids.length ? ids : session.lastResults,
    lastCity: tasks.find((t) => t.city)?.city ?? session.lastCity,
    lastSummary: sections.length
      ? { title: sections.map((s) => s.title).join(" and "), markdown: sections.map((s) => `### ${s.title}\n\n${s.markdown}`).join("\n\n") }
      : session.lastSummary,
  };
}
