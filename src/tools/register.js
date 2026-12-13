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

const READ_ONLY = { readOnlyHint: true, openWorldHint: true };
const WRITE_TOOLS = new Set(["submit_sitemap", "delete_sitemap"]);

/**
 * Registers one tool on either MCP SDK generation:
 * - @modelcontextprotocol/sdk 1.x (local stdio server): server.tool(name, description, shape, cb)
 * - @modelcontextprotocol/server 2.x (Cloudflare Worker): server.registerTool(name, { inputSchema }, cb)
 */
export function addTool(server, name, description, shape, handler) {
  const annotations = WRITE_TOOLS.has(name)
    ? { readOnlyHint: false, destructiveHint: name === "delete_sitemap", openWorldHint: true }
    : READ_ONLY;

  if (typeof server.tool === "function") {
    if (shape) return server.tool(name, description, shape, annotations, handler);
    return server.tool(name, description, annotations, handler);
  }
  return server.registerTool(
    name,
    { description, annotations, ...(shape && { inputSchema: z.object(shape) }) },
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
