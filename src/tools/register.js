import { z } from "zod";
import { toolDefinitions } from "./definitions.js";
import { wrapHandler } from "./middleware.js";
import { createRateLimiter } from "../utils/rate-limiter.js";

const limiterCache = new Map();

export function getLimiter({ max, windowMs, name }) {
  if (limiterCache.has(name)) return limiterCache.get(name);
  const limiter = createRateLimiter({ maxRequests: max, windowMs, name });
  limiterCache.set(name, limiter);
  return limiter;
}

// Human-readable titles, required by the Claude and ChatGPT directories.
export const TOOL_TITLES = Object.freeze({
  list_sites: "List Search Console properties",
  get_site: "Get Search Console property",
  query_search_analytics: "Query search performance",
  query_generative_ai_performance: "Query generative AI performance",
  compare_generative_ai_vs_overall: "Compare AI vs. overall performance",
  get_generative_ai_overview: "Generative AI performance overview",
  inspect_url: "Inspect URL index status",
  list_sitemaps: "List sitemaps",
  get_sitemap: "Get sitemap details",
  submit_sitemap: "Submit sitemap",
  delete_sitemap: "Delete sitemap",
  whoami: "Show signed-in Google account",
});

// Tools that change state: sitemaps in Search Console, or the local SQLite cache
// (local stdio server only).
const WRITE_TOOLS = new Set([
  "submit_sitemap",
  "delete_sitemap",
  "sync_search_data",
  "create_group",
  "update_group",
  "delete_group",
  "promote_cluster_to_group",
]);
const DESTRUCTIVE_TOOLS = new Set(["delete_sitemap", "delete_group"]);

function titleFor(name) {
  return TOOL_TITLES[name] ?? name.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
}

// openWorldHint is false: every tool works inside the user's own Search Console
// account, not the open internet.
export function annotationsFor(name) {
  const title = titleFor(name);
  if (!WRITE_TOOLS.has(name)) {
    return { title, readOnlyHint: true, destructiveHint: false, openWorldHint: false };
  }
  return { title, readOnlyHint: false, destructiveHint: DESTRUCTIVE_TOOLS.has(name), openWorldHint: false };
}

/**
 * Registers one tool on either MCP SDK generation:
 * - @modelcontextprotocol/sdk 1.x (local stdio server): server.tool(name, description, shape, cb)
 * - @modelcontextprotocol/server 2.x (Cloudflare Worker): server.registerTool(name, { inputSchema }, cb)
 */
export function addTool(server, name, description, shape, handler) {
  const annotations = annotationsFor(name);

  if (typeof server.tool === "function") {
    if (shape) return server.tool(name, description, shape, annotations, handler);
    return server.tool(name, description, annotations, handler);
  }
  return server.registerTool(
    name,
    { title: annotations.title, description, annotations, ...(shape && { inputSchema: z.object(shape) }) },
    handler
  );
}

/** Registers the Search Console tools that need only an API client (no local database). */
export function registerCoreTools(server, clientCtx) {
  for (const def of toolDefinitions) {
    const limiter = def.rateLimit ? getLimiter(def.rateLimit) : null;
    addTool(server, def.name, def.description, def.schema, wrapHandler(def.handler, clientCtx, limiter));
  }
}
