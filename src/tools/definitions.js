import { z } from "zod";
import { listSites, getSite } from "../gsc/sites.js";
import { querySearchAnalytics } from "../gsc/search-analytics.js";
import { listSitemaps, getSitemap, submitSitemap, deleteSitemap } from "../gsc/sitemaps.js";
import { inspectUrl } from "../gsc/url-inspection.js";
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

// ─── Tool definitions ───────────────────────────────────────────────────────

export const toolDefinitions = [
  // Sites
  {
    name: "list_sites",
    description:
      "List all verified sites and domain properties in your Google Search Console account.",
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
      searchType: z.enum(["web", "image", "video", "news", "discover", "googleNews"])
        .optional().default("web").describe('Search type. Defaults to "web".'),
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
