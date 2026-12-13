/**
 * Generative AI performance (AI Overviews, AI Mode) from the Search Console API.
 *
 * Google added this on 2026-12-09: searchanalytics.query accepts
 * `scope: "generativeAi"` to return only traffic from generative AI features
 * (the default, "overall", blends AI and classic results).
 * Reference: https://developers.google.com/webmaster-tools/v1/searchanalytics/query
 *
 * Constraints from the reference docs:
 * - `type` must be web, webMultimodal or discover.
 * - Data starts on 2026-05-18.
 * - No query-level breakdown and no average position.
 * - Rows grouped by date omit days without data (missing rows, not zeros).
 */
import { querySearchAnalytics } from "./search-analytics.js";
import { GscError } from "../utils/errors.js";

export const GENERATIVE_AI_DATA_START = "2026-05-18";
export const GENERATIVE_AI_TYPES = Object.freeze(["web", "webMultimodal", "discover"]);
export const GENERATIVE_AI_DIMENSIONS = Object.freeze(["date", "page", "country", "device"]);
export const GENERATIVE_AI_FILTER_DIMENSIONS = Object.freeze(["page", "country", "device"]);

const DAY_MS = 86_400_000;

const NOTES = Object.freeze([
  "Generative AI data covers Google's AI features (AI Overviews and AI Mode) and starts on 2026-05-18.",
  "Average position and query-level breakdowns are not available for generative AI data.",
  "When grouped by date, days without AI impressions are omitted rather than returned as zeros.",
]);

function parseDate(value, label) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value ?? "")) {
    throw new GscError(`${label} must be YYYY-MM-DD, got "${value}".`, { code: "INVALID_ARGUMENT", statusCode: 400 });
  }
  return new Date(`${value}T00:00:00Z`);
}

function formatDate(date) {
  return date.toISOString().slice(0, 10);
}

/** Validates a date range and moves the start up to the first day with AI data. */
export function resolveGenerativeAiRange(startDate, endDate) {
  const start = parseDate(startDate, "startDate");
  const end = parseDate(endDate, "endDate");
  if (end < start) {
    throw new GscError("endDate must be on or after startDate.", { code: "INVALID_ARGUMENT", statusCode: 400 });
  }
  if (endDate < GENERATIVE_AI_DATA_START) {
    throw new GscError(
      `Generative AI data starts on ${GENERATIVE_AI_DATA_START}; the requested range ends before that.`,
      { code: "INVALID_ARGUMENT", statusCode: 400 }
    );
  }
  if (startDate < GENERATIVE_AI_DATA_START) {
    return {
      startDate: GENERATIVE_AI_DATA_START,
      endDate,
      warning: `startDate moved from ${startDate} to ${GENERATIVE_AI_DATA_START}, the first day with generative AI data.`,
    };
  }
  return { startDate, endDate };
}

function previousPeriod(startDate, endDate) {
  const start = parseDate(startDate, "startDate");
  const end = parseDate(endDate, "endDate");
  const days = Math.round((end - start) / DAY_MS) + 1;
  const prevEnd = new Date(start.getTime() - DAY_MS);
  const prevStart = new Date(prevEnd.getTime() - (days - 1) * DAY_MS);
  return { startDate: formatDate(prevStart), endDate: formatDate(prevEnd) };
}

function assertType(type) {
  if (!GENERATIVE_AI_TYPES.includes(type)) {
    throw new GscError(
      `Generative AI data supports type ${GENERATIVE_AI_TYPES.join(", ")}; got "${type}".`,
      { code: "INVALID_ARGUMENT", statusCode: 400 }
    );
  }
}

function round(value, digits = 4) {
  if (value === null || value === undefined || Number.isNaN(value)) return null;
  const f = 10 ** digits;
  return Math.round(value * f) / f;
}

function ratio(part, whole) {
  return whole > 0 ? round(part / whole) : null;
}

function percentChange(current, previous) {
  return previous > 0 ? round((current - previous) / previous) : null;
}

/** Turns API rows ({keys, clicks, ...}) into objects keyed by dimension name. */
function namedRows(rows, dimensions) {
  return rows.map((row) => {
    const named = {};
    dimensions.forEach((dim, i) => {
      named[dim] = row.keys?.[i];
    });
    named.clicks = row.clicks ?? 0;
    named.impressions = row.impressions ?? 0;
    named.ctr = round(row.ctr ?? 0);
    return named;
  });
}

function totalsFromRows(rows) {
  const row = rows[0];
  const clicks = row?.clicks ?? 0;
  const impressions = row?.impressions ?? 0;
  return { clicks, impressions, ctr: ratio(clicks, impressions) ?? 0 };
}

async function runQuery(client, { siteUrl, startDate, endDate, type, scope, dimensions, filters, rowLimit, dataState }) {
  const { rows, metadata } = await querySearchAnalytics(client, {
    siteUrl,
    startDate,
    endDate,
    searchType: type,
    scope,
    ...(dimensions?.length && { dimensions }),
    ...(filters?.length && { filters }),
    rowLimit,
    ...(dataState && { dataState }),
  });
  return { rows, metadata };
}

/**
 * Generative AI clicks, impressions and CTR, optionally grouped by date, page,
 * country or device.
 */
export async function queryGenerativeAiPerformance(client, params) {
  const { siteUrl, dimensions = [], filters, type = "web", rowLimit = 1000, dataState } = params;
  assertType(type);
  const range = resolveGenerativeAiRange(params.startDate, params.endDate);

  const { rows, metadata } = await runQuery(client, {
    siteUrl,
    ...range,
    type,
    scope: "generativeAi",
    dimensions,
    filters,
    rowLimit,
    dataState,
  });

  return {
    siteUrl,
    scope: "generativeAi",
    type,
    startDate: range.startDate,
    endDate: range.endDate,
    ...(range.warning && { warning: range.warning }),
    rowCount: rows.length,
    rows: dimensions.length ? namedRows(rows, dimensions) : [totalsFromRows(rows)],
    ...(metadata && { metadata }),
    notes: NOTES,
  };
}

/**
 * Compares generative AI performance with overall performance (AI plus classic
 * results) for the same period, to show what share of a site's search traffic
 * comes from AI features, in total or per page, country, device or date.
 */
export async function compareGenerativeAiToOverall(client, params) {
  const { siteUrl, dimension, filters, type = "web", rowLimit = 250 } = params;
  assertType(type);
  const range = resolveGenerativeAiRange(params.startDate, params.endDate);
  const dimensions = dimension ? [dimension] : [];
  const common = { siteUrl, ...range, type, dimensions, filters };

  const [overall, ai] = await Promise.all([
    // Ask for more overall rows than AI rows so that pages with AI traffic
    // are likely to have an overall row to compare against.
    runQuery(client, { ...common, scope: "overall", rowLimit: Math.min(25000, rowLimit * 4) }),
    runQuery(client, { ...common, scope: "generativeAi", rowLimit }),
  ]);

  const compareRow = (aiRow, overallRow) => {
    const aiClicks = aiRow?.clicks ?? 0;
    const aiImpressions = aiRow?.impressions ?? 0;
    const allClicks = overallRow?.clicks ?? null;
    const allImpressions = overallRow?.impressions ?? null;
    return {
      generativeAi: { clicks: aiClicks, impressions: aiImpressions, ctr: ratio(aiClicks, aiImpressions) ?? 0 },
      overall: overallRow
        ? { clicks: allClicks, impressions: allImpressions, ctr: ratio(allClicks, allImpressions) ?? 0 }
        : null,
      aiShareOfClicks: overallRow ? ratio(aiClicks, allClicks) : null,
      aiShareOfImpressions: overallRow ? ratio(aiImpressions, allImpressions) : null,
    };
  };

  let rows;
  if (!dimension) {
    rows = [compareRow(ai.rows[0], overall.rows[0] ?? { clicks: 0, impressions: 0 })];
  } else {
    const overallByKey = new Map(overall.rows.map((r) => [r.keys?.[0], r]));
    rows = ai.rows.map((r) => ({ [dimension]: r.keys?.[0], ...compareRow(r, overallByKey.get(r.keys?.[0])) }));
    if (dimension === "date") rows.sort((a, b) => a.date.localeCompare(b.date));
  }

  return {
    siteUrl,
    type,
    startDate: range.startDate,
    endDate: range.endDate,
    ...(range.warning && { warning: range.warning }),
    groupedBy: dimension ?? null,
    rowCount: rows.length,
    rows,
    notes: [
      ...NOTES,
      "aiShareOfClicks = generative AI clicks / overall clicks. Overall already includes AI features.",
      "A null overall value means that row was outside the top overall rows the API returned.",
    ],
  };
}

/**
 * One-call summary: AI totals, share of overall traffic, change versus the
 * previous period of the same length, top pages and a daily trend.
 */
export async function getGenerativeAiOverview(client, params) {
  const { siteUrl, type = "web", topPages = 10, compareToPreviousPeriod = true } = params;
  assertType(type);
  const range = resolveGenerativeAiRange(params.startDate, params.endDate);
  const base = { siteUrl, type };
  const prev = previousPeriod(range.startDate, range.endDate);
  const comparePrevious = compareToPreviousPeriod && prev.endDate >= GENERATIVE_AI_DATA_START;
  const prevRange = comparePrevious ? resolveGenerativeAiRange(prev.startDate, prev.endDate) : null;

  const [aiTotals, overallTotals, pages, daily, previous] = await Promise.all([
    runQuery(client, { ...base, ...range, scope: "generativeAi", rowLimit: 1 }),
    runQuery(client, { ...base, ...range, scope: "overall", rowLimit: 1 }),
    runQuery(client, { ...base, ...range, scope: "generativeAi", dimensions: ["page"], rowLimit: topPages }),
    runQuery(client, { ...base, ...range, scope: "generativeAi", dimensions: ["date"], rowLimit: 1000 }),
    prevRange
      ? runQuery(client, { ...base, startDate: prevRange.startDate, endDate: prevRange.endDate, scope: "generativeAi", rowLimit: 1 })
      : Promise.resolve(null),
  ]);

  const ai = totalsFromRows(aiTotals.rows);
  const overall = totalsFromRows(overallTotals.rows);
  const prevTotals = previous ? totalsFromRows(previous.rows) : null;

  return {
    siteUrl,
    type,
    startDate: range.startDate,
    endDate: range.endDate,
    ...(range.warning && { warning: range.warning }),
    generativeAi: ai,
    overall,
    aiShareOfClicks: ratio(ai.clicks, overall.clicks),
    aiShareOfImpressions: ratio(ai.impressions, overall.impressions),
    previousPeriod: prevTotals
      ? {
          startDate: prevRange.startDate,
          endDate: prevRange.endDate,
          ...(prevRange.warning && { warning: "Previous period was shortened to start on 2026-05-18." }),
          generativeAi: prevTotals,
          clicksChange: percentChange(ai.clicks, prevTotals.clicks),
          impressionsChange: percentChange(ai.impressions, prevTotals.impressions),
        }
      : null,
    topPages: namedRows(pages.rows, ["page"]),
    dailyTrend: namedRows(daily.rows, ["date"]).sort((a, b) => a.date.localeCompare(b.date)),
    notes: NOTES,
  };
}
