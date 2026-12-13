import { z } from "zod";
import { listSites, getSite } from "../gsc/sites.js";
import { querySearchAnalytics } from "../gsc/search-analytics.js";
import { listSitemaps, getSitemap, submitSitemap, deleteSitemap } from "../gsc/sitemaps.js";
import { inspectUrl } from "../gsc/url-inspection.js";
import {
  queryGenerativeAiPerformance,
  compareGenerativeAiToOverall,
  getGenerativeAiOverview,
  GENERATIVE_AI_TYPES,
  GENERATIVE_AI_DIMENSIONS,
  GENERATIVE_AI_FILTER_DIMENSIONS,
} from "../gsc/generative-ai.js";
import { RATE_LIMITS } from "../utils/constants.js";

// ─── Shared schema fragments ───────────────────────────────────────────────

const siteUrlField = z
  .string()
  .describe(
    'The site URL in Google Search Console. ' +
    'Use "sc-domain:example.com" for domain properties or "https://example.com/" for URL-prefix.'
  );

const feedpathField = z
  .string()
  .describe("Full URL of the sitemap, e.g. https://example.com/sitemap.xml");

const filterSchema = z.object({
  dimension: z.enum(["country", "device", "page", "query", "searchAppearance"]).describe("Dimension to filter on"),
  operator: z.enum(["contains", "equals", "notContains", "notEquals", "includingRegex", "excludingRegex"])
    .optional().default("equals").describe('Filter operator. Defaults to "equals".'),
  expression: z.string().describe(
    "Value to filter by. Country: 3-letter ISO codes (USA, GBR). Device: DESKTOP, MOBILE, TABLET."
  ),
});

const genAiFilterSchema = z.object({
  dimension: z.enum(GENERATIVE_AI_FILTER_DIMENSIONS).describe("Dimension to filter on (query filters are not supported for generative AI data)"),
  operator: z.enum(["contains", "equals", "notContains", "notEquals", "includingRegex", "excludingRegex"])
    .optional().default("equals").describe('Filter operator. Defaults to "equals".'),
  expression: z.string().describe(
    "Value to filter by. Country: 3-letter ISO codes (USA, GBR). Device: DESKTOP, MOBILE, TABLET."
  ),
});

const genAiTypeField = z.enum(GENERATIVE_AI_TYPES).optional().default("web")
  .describe('Search type: "web" (default), "webMultimodal" or "discover". Other types have no generative AI data.');

const genAiDateFields = {
  startDate: z.string().describe("Start date YYYY-MM-DD (Pacific Time). Generative AI data starts 2026-05-18; earlier dates are moved up."),
  endDate: z.string().describe("End date YYYY-MM-DD (Pacific Time). Must be >= startDate."),
};

// ─── Tool definitions ───────────────────────────────────────────────────────

export const toolDefinitions = [
  // Sites
  {
    name: "list_sites",
    description:
      "List all verified sites, domain properties and platform properties (YouTube, Instagram, TikTok, X) " +
      "in your Google Search Console account.",
    handler: listSites,
    rateLimit: { max: RATE_LIMITS.SITES_QPM, windowMs: 60_000, name: "sites" },
  },
  {
    name: "get_site",
    description:
      "Get details for a specific site — permission level, verification status.",
    schema: { siteUrl: siteUrlField },
    handler: getSite,
    rateLimit: { max: RATE_LIMITS.SITES_QPM, windowMs: 60_000, name: "sites" },
  },

  // Search Analytics
  {
    name: "query_search_analytics",
    description:
      "Query search performance data (clicks, impressions, CTR, position). " +
      "Supports dimensions (query, page, date, country, device, searchAppearance), " +
      "filters, and pagination. Use to find top queries, track trends, compare devices/countries.",
    schema: {
      siteUrl: siteUrlField,
      startDate: z.string().describe("Start date YYYY-MM-DD. Data available from 16 months ago."),
      endDate: z.string().describe("End date YYYY-MM-DD. Must be >= startDate."),
      dimensions: z
        .array(z.enum(["date", "query", "page", "country", "device", "searchAppearance"]))
        .optional()
        .describe(
          'Dimensions to group by. Common: ["query"], ["page"], ["query","page"], ["date","query"]. ' +
          "searchAppearance cannot be combined with other dimensions in filters."
        ),
      filters: z.array(filterSchema).optional().describe(
        "Filters to narrow results (ANDed). Example: [{dimension:'country',expression:'USA'}]"
      ),
      searchType: z.enum(["web", "webMultimodal", "image", "video", "news", "discover", "googleNews"])
        .optional().default("web").describe('Search type. Defaults to "web".'),
      scope: z.enum(["overall", "generativeAi"]).optional()
        .describe(
          '"overall" (default) blends classic results and generative AI features. ' +
          '"generativeAi" returns only AI Overviews / AI Mode traffic: data from 2026-05-18, ' +
          "type must be web, webMultimodal or discover, no position and no query dimension."
        ),
      aggregationType: z.enum(["auto", "byPage", "byProperty"]).optional()
        .describe('"auto" groups by page when page dimension present, by property otherwise.'),
      rowLimit: z.number().int().min(1).max(25000).optional().default(1000)
        .describe("Max rows (1-25000). Default 1000. Use with startRow for pagination."),
      startRow: z.number().int().min(0).optional().default(0)
        .describe("Zero-based row offset for pagination."),
      dataState: z.enum(["all", "final"]).optional()
        .describe('"all" includes recent data. "final" returns only finalized data (2-3 day delay).'),
    },
    handler: querySearchAnalytics,
    rateLimit: { max: RATE_LIMITS.SEARCH_ANALYTICS_QPM, windowMs: 60_000, name: "analytics" },
  },

  // Generative AI performance (AI Overviews, AI Mode)
  {
    name: "query_generative_ai_performance",
    description:
      "Query how a site performs in Google's generative AI features (AI Overviews and AI Mode): " +
      "clicks, impressions and CTR, optionally grouped by date, page, country or device. " +
      "Uses the Search Console API's generativeAi scope. Data starts 2026-05-18; " +
      "no query-level breakdown and no average position.",
    schema: {
      siteUrl: siteUrlField,
      ...genAiDateFields,
      dimensions: z.array(z.enum(GENERATIVE_AI_DIMENSIONS)).optional()
        .describe('Dimensions to group by, e.g. ["page"], ["date"], ["country","device"]. Omit for totals.'),
      filters: z.array(genAiFilterSchema).optional()
        .describe("Filters to narrow results (ANDed). Example: [{dimension:'page',operator:'contains',expression:'/blog/'}]"),
      type: genAiTypeField,
      rowLimit: z.number().int().min(1).max(25000).optional().default(1000)
        .describe("Max rows (1-25000). Default 1000. Rows are sorted by clicks unless grouped by date."),
      dataState: z.enum(["all", "final"]).optional()
        .describe('"final" (default) returns finalized data; "all" includes fresh, incomplete data.'),
    },
    handler: queryGenerativeAiPerformance,
    rateLimit: { max: RATE_LIMITS.SEARCH_ANALYTICS_QPM, windowMs: 60_000, name: "analytics" },
  },
  {
    name: "compare_generative_ai_vs_overall",
    description:
      "Compare generative AI (AI Overviews / AI Mode) performance with overall search performance " +
      "for the same period, and compute AI's share of clicks and impressions. " +
      "Group by page, country, device or date to see where AI features drive the most traffic.",
    schema: {
      siteUrl: siteUrlField,
      ...genAiDateFields,
      dimension: z.enum(GENERATIVE_AI_DIMENSIONS).optional()
        .describe("Optional single dimension to break the comparison down by. Omit for site totals."),
      filters: z.array(genAiFilterSchema).optional()
        .describe("Filters applied to both the generative AI and overall queries."),
      type: genAiTypeField,
      rowLimit: z.number().int().min(1).max(5000).optional().default(250)
        .describe("Max generative AI rows to compare (1-5000). Default 250."),
    },
    handler: compareGenerativeAiToOverall,
    rateLimit: { max: RATE_LIMITS.SEARCH_ANALYTICS_QPM, windowMs: 60_000, name: "analytics" },
  },
  {
    name: "get_generative_ai_overview",
    description:
      "One-call summary of a site's generative AI search performance: totals, share of overall " +
      "traffic, change versus the previous period, top pages in AI features, and a daily trend.",
    schema: {
      siteUrl: siteUrlField,
      ...genAiDateFields,
      type: genAiTypeField,
      topPages: z.number().int().min(1).max(100).optional().default(10)
        .describe("How many top pages (by generative AI clicks) to include. Default 10."),
      compareToPreviousPeriod: z.boolean().optional().default(true)
        .describe("Compare with the previous period of the same length, when it has data. Default true."),
    },
    handler: getGenerativeAiOverview,
    rateLimit: { max: RATE_LIMITS.SEARCH_ANALYTICS_QPM, windowMs: 60_000, name: "analytics" },
  },

  // URL Inspection
  {
    name: "inspect_url",
    description:
      "Check a URL's index status — crawling, indexing, mobile usability, rich results, AMP. " +
      "Limited to 2,000/day per site.",
    schema: {
      inspectionUrl: z.string().describe("Fully-qualified URL to inspect (must be under siteUrl)."),
      siteUrl: siteUrlField,
      languageCode: z.string().optional().describe('Optional BCP-47 language code, e.g. "en-US".'),
    },
    handler: inspectUrl,
    rateLimit: { max: RATE_LIMITS.URL_INSPECTION_QPD, windowMs: 86_400_000, name: "inspection" },
  },

  // Sitemaps
  {
    name: "list_sitemaps",
    description: "List all sitemaps for a site — URL, type, submission time, index status.",
    schema: { siteUrl: siteUrlField },
    handler: listSitemaps,
    rateLimit: { max: RATE_LIMITS.SITEMAPS_QPM, windowMs: 60_000, name: "sitemaps" },
  },
  {
    name: "get_sitemap",
    description: "Get sitemap details — contents breakdown, last download time, errors.",
    schema: { siteUrl: siteUrlField, feedpath: feedpathField },
    handler: getSitemap,
    rateLimit: { max: RATE_LIMITS.SITEMAPS_QPM, windowMs: 60_000, name: "sitemaps" },
  },
  {
    name: "submit_sitemap",
    description: "Submit a new sitemap to Google Search Console.",
    schema: { siteUrl: siteUrlField, feedpath: feedpathField },
    handler: submitSitemap,
    rateLimit: { max: RATE_LIMITS.SITEMAPS_QPM, windowMs: 60_000, name: "sitemaps" },
  },
  {
    name: "delete_sitemap",
    description:
      "Remove a sitemap from GSC tracking. Does not delete the actual file.",
    schema: { siteUrl: siteUrlField, feedpath: feedpathField },
    handler: deleteSitemap,
    rateLimit: { max: RATE_LIMITS.SITEMAPS_QPM, windowMs: 60_000, name: "sitemaps" },
  },
];
