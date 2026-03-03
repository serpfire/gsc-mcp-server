import { z } from "zod";

const siteUrlArg = z.string().describe('Site to analyze: "sc-domain:example.com" or "https://example.com/".');

export function registerPrompts(server) {
  server.prompt(
    "seo_performance_analysis",
    "Guided SEO performance analysis — top queries, pages, CTR, device breakdown, trends.",
    {
      siteUrl: siteUrlArg,
      period: z.string().optional().describe('Analysis period, e.g. "last 7 days", "last 28 days". Default: last 28 days.'),
    },
    async ({ siteUrl, period }) => ({
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text: [
              `Perform a comprehensive SEO performance analysis for ${siteUrl} over the ${period ?? "last 28 days"}.`,
              "",
              "Steps:",
              "1. **Top Queries**: query_search_analytics dimensions=['query'], top 20 by clicks. Find high-impression/low-CTR opportunities.",
              "2. **Top Pages**: dimensions=['page'], top 20. Note declining positions.",
              "3. **Device Breakdown**: dimensions=['device']. Flag mobile performance gaps.",
              "4. **Trends**: dimensions=['date']. Identify drops or spikes.",
              "5. **Countries**: dimensions=['country'], top 5 by clicks.",
              "",
              "Summarize: total metrics, top 5 opportunity keywords, concerning trends, recommendations.",
            ].join("\n"),
          },
        },
      ],
    })
  );

  server.prompt(
    "index_coverage_check",
    "Systematic URL indexation check — inspects URLs and reports index/crawl status.",
    {
      siteUrl: siteUrlArg,
      urls: z.string().describe("Comma-separated URLs to check."),
    },
    async ({ siteUrl, urls }) => {
      const urlList = urls.split(",").map((u) => u.trim()).filter(Boolean);
      return {
        messages: [
          {
            role: "user",
            content: {
              type: "text",
              text: [
                `Check index coverage for these URLs on ${siteUrl}:`,
                ...urlList.map((url, i) => `${i + 1}. ${url}`),
                "",
                "For each, use inspect_url and report: index status, crawl status/HTTP code, last crawl date, canonical match, mobile usability, rich results.",
                "",
                "Provide a summary table and flag URLs needing attention. (2,000 inspections/day limit)",
              ].join("\n"),
            },
          },
        ],
      };
    }
  );

  server.prompt(
    "seo_opportunity_analysis",
    "Comprehensive SEO opportunity analysis using cached data — low-hanging fruit, cannibalization, trends, and group performance.",
    {
      siteUrl: siteUrlArg,
      startDate: z.string().optional().describe("Start date YYYY-MM-DD. Default: 28 days ago."),
      endDate: z.string().optional().describe("End date YYYY-MM-DD. Default: 3 days ago (finalized data)."),
    },
    async ({ siteUrl, startDate, endDate }) => {
      const end = endDate ?? threeDaysAgo();
      const start = startDate ?? daysAgo(28);
      return {
        messages: [
          {
            role: "user",
            content: {
              type: "text",
              text: [
                `Run a comprehensive SEO opportunity analysis for ${siteUrl} from ${start} to ${end}.`,
                "",
                "Steps:",
                `1. **Sync Data**: sync_search_data(siteUrl="${siteUrl}", startDate="${start}", endDate="${end}")`,
                "2. **Low-Hanging Fruit**: find_low_hanging_fruit — top 20 opportunities by score. For each, note current position, impressions, and CTR gap.",
                "3. **Cannibalization**: detect_cannibalization — top 10 cannibalized queries. Note severity, recommendation, and competing pages.",
                "4. **Trending Queries**: find_trending_queries(direction='growing') — top 10 growing queries. Also check declining.",
                "5. **Trending Pages**: find_trending_pages(direction='declining') — flag pages losing traffic.",
                "6. **Group Performance**: If groups exist, get_group_performance to compare segments.",
                "",
                "Deliverables:",
                "- Priority action list: top 5 quick wins from low-hanging fruit",
                "- Cannibalization resolution plan for top 3 affected queries",
                "- Growth opportunities from trending analysis",
                "- Risk alerts from declining trends",
              ].join("\n"),
            },
          },
        ],
      };
    }
  );
}

function threeDaysAgo() {
  return daysAgo(3);
}

function daysAgo(n) {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return d.toISOString().split("T")[0];
}
