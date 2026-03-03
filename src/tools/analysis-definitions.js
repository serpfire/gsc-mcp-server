import { z } from "zod";
import { syncSearchData } from "../analysis/sync.js";
import { findLowHangingFruit } from "../analysis/low-hanging-fruit.js";
import { detectCannibalization } from "../analysis/cannibalization.js";
import { findTrendingQueries, findTrendingPages } from "../analysis/trending.js";
import { analyzeTrafficDrop } from "../analysis/traffic-drop.js";
import { getGroupPerformance } from "../analysis/group-performance.js";
import {
  createGroup,
  listGroups,
  getGroup,
  updateGroup,
  deleteGroup,
  testGroup,
} from "../analysis/groups/manager.js";
import { discoverQueryGroups, promoteClusterToGroup } from "../analysis/semantic/discover.js";
import { autoSegmentPages } from "../analysis/auto-segment.js";
import { autoGroupQueries } from "../analysis/auto-group.js";
import { RATE_LIMITS } from "../utils/constants.js";

const siteUrlField = z
  .string()
  .describe(
    'The site URL in Google Search Console. ' +
    'Use "sc-domain:example.com" for domain properties or "https://example.com/" for URL-prefix.'
  );

const urlSegmentField = z
  .string()
  .optional()
  .describe("Optional: name of a URL segment group (dimension='page') to filter by.");

const queryGroupField = z
  .string()
  .optional()
  .describe("Optional: name of a query group (dimension='query') to filter by.");

export const analysisToolDefinitions = [
  // ─── Data Sync ────────────────────────────────────────────────────────
  {
    name: "sync_search_data",
    description:
      "Fetch all (query, page, date) performance data from Google Search Console into the local SQLite cache. " +
      "Paginates automatically through all results. Incremental by default — skips date ranges already synced. " +
      "Use force=true to re-sync. Required before running any analysis tool.",
    schema: {
      siteUrl: siteUrlField,
      startDate: z.string().describe("Start date YYYY-MM-DD."),
      endDate: z.string().describe("End date YYYY-MM-DD."),
      force: z
        .boolean()
        .optional()
        .default(false)
        .describe("Force re-sync even if data already cached."),
    },
    handler: syncSearchData,
    rateLimit: { max: RATE_LIMITS.SEARCH_ANALYTICS_QPM, windowMs: 60_000, name: "analytics" },
  },

  // ─── Analysis Tools ───────────────────────────────────────────────────
  {
    name: "find_low_hanging_fruit",
    description:
      "Find SEO opportunities — queries ranking position 2-20 with high impressions but low CTR. " +
      "Scored by: impressions * (21 - position) * (1 - ctr). Higher = more untapped potential. " +
      "Accepts optional urlSegment and queryGroup filters.",
    schema: {
      siteUrl: siteUrlField,
      minPosition: z.number().optional().default(2).describe("Minimum avg position (default: 2)."),
      maxPosition: z.number().optional().default(20).describe("Maximum avg position (default: 20)."),
      minImpressions: z.number().optional().default(100).describe("Minimum total impressions (default: 100)."),
      limit: z.number().optional().default(50).describe("Max results to return (default: 50)."),
      urlSegment: urlSegmentField,
      queryGroup: queryGroupField,
    },
    handler: findLowHangingFruit,
  },
  {
    name: "detect_cannibalization",
    description:
      "Detect keyword cannibalization — queries ranking on 2+ URLs. Uses HHI (Herfindahl-Hirschman Index) " +
      "on click share to score severity. Recommends REDIRECT_OTHERS, CONSOLIDATE, or DIFFERENTIATE. " +
      "Accepts optional urlSegment and queryGroup filters.",
    schema: {
      siteUrl: siteUrlField,
      minUrls: z.number().optional().default(2).describe("Minimum number of URLs per query (default: 2)."),
      minImpressions: z.number().optional().default(50).describe("Minimum total impressions (default: 50)."),
      limit: z.number().optional().default(50).describe("Max results to return (default: 50)."),
      urlSegment: urlSegmentField,
      queryGroup: queryGroupField,
    },
    handler: detectCannibalization,
  },
  {
    name: "find_trending_queries",
    description:
      "Find queries with the biggest growth or decline. Compares current period vs prior period (PoP) " +
      "or same period last year (YoY). Ranked by impact score. Detects new and lost queries. " +
      "Accepts optional urlSegment and queryGroup filters.",
    schema: {
      siteUrl: siteUrlField,
      endDate: z.string().describe("End of current period YYYY-MM-DD (default: today - 3 days for finalized data)."),
      periodDays: z.enum(["7", "14", "28", "30", "90"]).optional().default("28")
        .describe("Period length in days."),
      comparisonMode: z.enum(["pop", "yoy"]).optional().default("pop")
        .describe("Comparison mode: period-over-period or year-over-year."),
      direction: z.enum(["growing", "declining", "both"]).optional().default("both")
        .describe("Filter by direction of change."),
      metric: z.enum(["clicks", "impressions", "position"]).optional().default("clicks")
        .describe("Primary metric for direction filtering."),
      minImpressions: z.number().optional().default(50)
        .describe("Minimum impressions in current period."),
      limit: z.number().optional().default(50).describe("Max results."),
      urlSegment: urlSegmentField,
      queryGroup: queryGroupField,
    },
    handler: findTrendingQueries,
  },
  {
    name: "find_trending_pages",
    description:
      "Find pages with the biggest growth or decline. Same comparison modes as trending queries. " +
      "Ranked by impact score. Detects new and lost pages. Accepts optional urlSegment and queryGroup filters.",
    schema: {
      siteUrl: siteUrlField,
      endDate: z.string().describe("End of current period YYYY-MM-DD."),
      periodDays: z.enum(["7", "14", "28", "30", "90"]).optional().default("28")
        .describe("Period length in days."),
      comparisonMode: z.enum(["pop", "yoy"]).optional().default("pop")
        .describe("Comparison mode: period-over-period or year-over-year."),
      direction: z.enum(["growing", "declining", "both"]).optional().default("both")
        .describe("Filter by direction of change."),
      metric: z.enum(["clicks", "impressions", "position"]).optional().default("clicks")
        .describe("Primary metric for direction filtering."),
      minImpressions: z.number().optional().default(50)
        .describe("Minimum impressions in current period."),
      limit: z.number().optional().default(50).describe("Max results."),
      urlSegment: urlSegmentField,
      queryGroup: queryGroupField,
    },
    handler: findTrendingPages,
  },
  {
    name: "analyze_traffic_drop",
    description:
      "Diagnose a traffic drop by comparing performance before and after a specific date " +
      "across 5 views: site-level, GBP vs organic URLs, query groups, URL segments, and " +
      "brand vs non-brand. Detects algorithm update signal when all views move in the same direction. " +
      "Requires synced data covering at least 1 month before and after the event date.",
    schema: {
      siteUrl: siteUrlField,
      eventDate: z.string().describe("The suspected drop/change date in YYYY-MM-DD format."),
      brandPatterns: z
        .array(z.string())
        .optional()
        .describe(
          "Regex patterns that identify brand queries. " +
          "If omitted, attempts to auto-detect from site domain name."
        ),
      gbpPatterns: z
        .array(z.string())
        .optional()
        .describe(
          "Regex patterns that identify Google Business Profile URLs via UTM parameters. " +
          "Defaults to common GMB/GBP UTM patterns."
        ),
    },
    handler: analyzeTrafficDrop,
  },
  {
    name: "get_group_performance",
    description:
      "Get aggregated metrics broken down by named groups. Compare blog vs product vs other. " +
      "Shows clicks, impressions, CTR, position, and share percentages for each group.",
    schema: {
      siteUrl: siteUrlField,
      dimension: z.enum(["page", "query"]).describe("Group dimension: 'page' for URL segments, 'query' for query groups."),
      startDate: z.string().describe("Start date YYYY-MM-DD."),
      endDate: z.string().describe("End date YYYY-MM-DD."),
    },
    handler: getGroupPerformance,
  },

  // ─── Group Management ─────────────────────────────────────────────────
  {
    name: "create_group",
    description:
      "Create a group with OR/AND/NOT regex rules. Use dimension='page' for URL segments, " +
      "'query' for query groups. Groups enable filtering in all analysis tools.",
    schema: {
      siteUrl: siteUrlField,
      name: z.string().describe("Group name (e.g., 'blog', 'brand-terms')."),
      dimension: z.enum(["page", "query"]).describe("'page' for URL segments, 'query' for query groups."),
      description: z.string().optional().describe("Optional description."),
      rules: z
        .array(
          z.object({
            combinator: z
              .enum(["OR", "AND", "NOT"])
              .optional()
              .default("OR")
              .describe("Rule combinator: OR (any match), AND (all must match), NOT (exclude)."),
            pattern: z.string().describe("Regex pattern to match against."),
          })
        )
        .describe(
          "Rules: OR forms base set, AND narrows, NOT excludes. " +
          "Example: [{combinator:'OR', pattern:'/blog/'}, {combinator:'NOT', pattern:'/draft/'}]"
        ),
    },
    handler: wrapGroupHandler(createGroup),
  },
  {
    name: "list_groups",
    description: "List all groups, optionally filtered by dimension (page or query).",
    schema: {
      siteUrl: siteUrlField,
      dimension: z.enum(["page", "query"]).optional().describe("Filter by dimension."),
    },
    handler: wrapGroupHandler(listGroups),
  },
  {
    name: "get_group",
    description: "Get group details including all rules.",
    schema: {
      siteUrl: siteUrlField,
      groupId: z.number().describe("Group ID."),
    },
    handler: wrapGroupHandler(getGroup),
  },
  {
    name: "update_group",
    description: "Update group description and/or replace rules.",
    schema: {
      siteUrl: siteUrlField,
      groupId: z.number().describe("Group ID to update."),
      description: z.string().optional().describe("New description."),
      rules: z
        .array(
          z.object({
            combinator: z.enum(["OR", "AND", "NOT"]).optional().default("OR"),
            pattern: z.string(),
          })
        )
        .optional()
        .describe("New rules to replace existing ones."),
    },
    handler: wrapGroupHandler(updateGroup),
  },
  {
    name: "delete_group",
    description: "Delete a group and all its rules.",
    schema: {
      siteUrl: siteUrlField,
      groupId: z.number().describe("Group ID to delete."),
    },
    handler: wrapGroupHandler(deleteGroup),
  },
  {
    name: "test_group",
    description:
      "Test a group against cached data. Shows match count, match rate, and sample matches/non-matches. " +
      "Essential for debugging regex patterns before using groups in analysis.",
    schema: {
      siteUrl: siteUrlField,
      groupId: z.number().describe("Group ID to test."),
      limit: z.number().optional().default(20).describe("Max sample items to return."),
    },
    handler: wrapGroupHandler(testGroup),
  },

  // ─── Semantic Discovery ───────────────────────────────────────────────
  {
    name: "discover_query_groups",
    description:
      "Auto-cluster queries using word overlap (25%), n-gram similarity (15%), and page co-occurrence (60%). " +
      "Connected components algorithm groups semantically similar queries. Results stored for promote_cluster_to_group.",
    schema: {
      siteUrl: siteUrlField,
      threshold: z.number().optional().describe("Similarity threshold (0-1). Default: 0.3."),
      maxQueriesPerPage: z
        .number()
        .optional()
        .describe("Skip pages with more than N ranking queries (filters homepage noise). Default: 200."),
    },
    handler: discoverQueryGroups,
  },
  {
    name: "promote_cluster_to_group",
    description:
      "Convert a discovered semantic cluster into a named query group for use in analysis filters.",
    schema: {
      siteUrl: siteUrlField,
      clusterId: z.number().describe("Cluster ID from discover_query_groups results."),
      groupName: z.string().describe("Name for the new query group."),
    },
    handler: promoteClusterToGroup,
  },

  // ─── Auto-Segmentation ──────────────────────────────────────────────
  {
    name: "auto_segment_pages",
    description:
      "Automatically create URL segment groups by analyzing page URL patterns in cached data. " +
      "Detects path directory clusters and content categories from actual URL structure. " +
      "Skips groups that already exist. Use dryRun=true to preview without creating.",
    schema: {
      siteUrl: siteUrlField,
      minPages: z.number().optional().default(5)
        .describe("Minimum number of pages to form a segment (default: 5)."),
      minSharePct: z.number().optional().default(0.02)
        .describe("Minimum share of total pages to qualify (default: 2%)."),
      maxSegments: z.number().optional().default(15)
        .describe("Maximum number of segments to create (default: 15)."),
      dryRun: z.boolean().optional().default(false)
        .describe("Preview segments without creating groups."),
    },
    handler: autoSegmentPages,
  },
  {
    name: "auto_group_queries",
    description:
      "Automatically create query groups by analyzing search query patterns in cached data. " +
      "Detects brand queries, high-frequency topic n-grams, and intent modifiers (local, informational, commercial, comparison). " +
      "Skips groups that already exist. Use dryRun=true to preview without creating.",
    schema: {
      siteUrl: siteUrlField,
      minQueries: z.number().optional().default(10)
        .describe("Minimum queries to form a group (default: 10)."),
      minImpressions: z.number().optional().default(100)
        .describe("Minimum total impressions for n-gram to qualify (default: 100)."),
      maxGroups: z.number().optional().default(15)
        .describe("Maximum groups to create (default: 15)."),
      dryRun: z.boolean().optional().default(false)
        .describe("Preview groups without creating."),
      brandOverride: z.string().optional()
        .describe("Override auto-detected brand name."),
    },
    handler: autoGroupQueries,
  },
];

/**
 * Group management functions take (db, params) instead of ({client, db}, params).
 * This wrapper adapts them to the analysis handler signature.
 */
function wrapGroupHandler(fn) {
  return async ({ db }, params) => fn(db, params);
}
