// Week 11: weekly market report email, populated from california_sold through the
// Week 5 market stats agent. Builds the subject, a plain-text body and an HTML body;
// the result goes through draftEmail(), so it is reviewed before anything is sent.

import type { Pool } from "mysql2/promise";
import { runMarketStats, type MarketStatsOutput } from "../marketStats/index.js";
import { escapeHtml } from "./guardrails.js";

export interface MarketReport {
  subject: string;
  text: string;
  html: string;
}

const usd = (n: number | null) => (n === null ? "n/a" : `$${Math.round(n).toLocaleString("en-US")}`);
const num = (n: number | null, digits = 0) => (n === null ? "n/a" : n.toLocaleString("en-US", { maximumFractionDigits: digits }));
const change = (n: number | null | undefined) => (n === null || n === undefined ? "" : ` (${n > 0 ? "+" : ""}${n.toFixed(1)}% vs prior month)`);

/** The report template, from a market stats result. Pure, so it is easy to test. */
export function buildMarketReport(stats: MarketStatsOutput, asOf: Date): MarketReport {
  const place = stats.scope.city ?? stats.scope.zip ?? "California";
  const week = asOf.toISOString().slice(0, 10);
  const o = stats.overall;
  const last = stats.trend.at(-1);

  const rows: [string, string][] = [
    ["Homes sold", `${num(o?.sales ?? null)} in the last ${stats.scope.months} month${stats.scope.months === 1 ? "" : "s"}`],
    ["Median sale price", usd(o?.medianClosePrice ?? null) + change(last?.changes.medianClosePrice.mom)],
    ["Median price per sq ft", usd(o?.medianPricePerSqft ?? null) + change(last?.changes.medianPricePerSqft.mom)],
    ["Average days on market", num(o?.avgDaysOnMarket ?? null, 1) + change(last?.changes.avgDaysOnMarket.mom)],
    ["List-to-close ratio", o?.listToClosePct === null || o?.listToClosePct === undefined ? "n/a" : `${o.listToClosePct.toFixed(1)}% of asking`],
    ["Active listings", num(stats.inventory.activeListings)],
    ["Months of supply", num(stats.inventory.monthsOfSupply, 1)],
  ];
  const recent = stats.trend.slice(-6).map((t) => `${t.month}: ${num(t.sales)} sales, median ${usd(t.medianClosePrice)}`);
  const read = stats.read.summary;
  const disclaimer = "Based on MLS closed sales (california_sold) and active listings (rets_property). Informational only, not financial advice.";

  const subject = `Weekly market report: ${place} — week of ${week}`;
  const text = [
    `Weekly market report: ${place}`,
    `Week of ${week}`,
    rows.map(([k, v]) => `${k}: ${v}`).join("\n"),
    read ? `The market: ${read}` : "",
    recent.length ? `Recent months\n${recent.join("\n")}` : "",
    disclaimer,
  ].filter(Boolean).join("\n\n");

  const cell = "padding:6px 12px;border-bottom:1px solid #e5e5e5;";
  const html = [
    `<div style="font-family:Arial,sans-serif;max-width:600px;color:#222">`,
    `<h2 style="margin:0">Weekly market report: ${escapeHtml(place)}</h2>`,
    `<p style="color:#666;margin-top:4px">Week of ${escapeHtml(week)}</p>`,
    `<table style="border-collapse:collapse;width:100%">`,
    ...rows.map(([k, v]) => `<tr><td style="${cell}">${escapeHtml(k)}</td><td style="${cell}text-align:right"><b>${escapeHtml(v)}</b></td></tr>`),
    `</table>`,
    read ? `<p><b>The market:</b> ${escapeHtml(read)}</p>` : "",
    recent.length ? `<h3>Recent months</h3><ul>${recent.map((r) => `<li>${escapeHtml(r)}</li>`).join("")}</ul>` : "",
    `<p style="color:#888;font-size:12px">${escapeHtml(disclaimer)}</p>`,
    `</div>`,
  ].filter(Boolean).join("\n");

  return { subject, text, html };
}

// Default window is 6 months: with weekly sales counts in a single city often in the
// single digits, a 1-week window is too noisy to report on. Change it with --months.
export async function weeklyMarketReport(pool: Pool, city: string, months = 6, asOf = new Date()): Promise<MarketReport> {
  const stats = await runMarketStats(pool, { city, months });
  return buildMarketReport(stats, asOf);
}
