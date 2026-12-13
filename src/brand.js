/**
 * Branding shared by the local (stdio) server and the Cloudflare Worker.
 * Change these values in one place to update the server info, the MCP
 * instructions, the OAuth consent page, and the landing page.
 */
export const BRAND = Object.freeze({
  serverName: "gsc-mcp-server",
  productName: "Google Search Console MCP Server",
  presentedBy: "SEOLoop",
  // Set to SEOLoop's public website to link it from the landing and consent pages.
  presentedByUrl: "https://seoloop.io",
  // Legal entity and contact shown on the privacy, terms and support pages.
  companyName: "SEOLoop",
  supportEmail: "hello@seoloop.io",
  version: "1.1.0",
});

export const PRESENTED_BY_LINE = `Presented by ${BRAND.presentedBy}`;

export const SERVER_TITLE = `${BRAND.productName}, presented by ${BRAND.presentedBy}`;

export const SERVER_DESCRIPTION =
  `Google Search Console data for AI assistants: search performance, generative AI ` +
  `(AI Overviews / AI Mode) performance, URL inspection and sitemaps. ${PRESENTED_BY_LINE}.`;

export const SERVER_INSTRUCTIONS = [
  `${SERVER_TITLE}.`,
  "Use list_sites first to find the exact siteUrl (domain properties look like sc-domain:example.com).",
  "For traffic from Google's generative AI features (AI Overviews, AI Mode), use the " +
    "generative AI tools: query_generative_ai_performance, compare_generative_ai_vs_overall " +
    "and get_generative_ai_overview. Generative AI data starts on 2026-05-18 and has no " +
    "query-level breakdown or average position.",
].join("\n");

export function serverInfo() {
  return {
    name: BRAND.serverName,
    title: SERVER_TITLE,
    version: BRAND.version,
    description: SERVER_DESCRIPTION,
    ...(BRAND.presentedByUrl && { websiteUrl: BRAND.presentedByUrl }),
  };
}
