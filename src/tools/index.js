import { toolDefinitions } from "./definitions.js";
import { analysisToolDefinitions } from "./analysis-definitions.js";
import { wrapHandler, wrapAnalysisHandler } from "./middleware.js";
import { createRateLimiter } from "../utils/rate-limiter.js";
import { registerAuthTools } from "./auth.js";

const limiterCache = new Map();

function getLimiter({ max, windowMs, name }) {
  if (limiterCache.has(name)) return limiterCache.get(name);
  const limiter = createRateLimiter({ maxRequests: max, windowMs, name });
  limiterCache.set(name, limiter);
  return limiter;
}

export function registerTools(server, clientCtx, db) {
  for (const def of toolDefinitions) {
    const limiter = def.rateLimit ? getLimiter(def.rateLimit) : null;
    const handler = wrapHandler(def.handler, clientCtx, limiter);

    if (def.schema) {
      server.tool(def.name, def.description, def.schema, handler);
    } else {
      server.tool(def.name, def.description, handler);
    }
  }

  for (const def of analysisToolDefinitions) {
    const limiter = def.rateLimit ? getLimiter(def.rateLimit) : null;
    const handler = wrapAnalysisHandler(def.handler, clientCtx, db, limiter);
    server.tool(def.name, def.description, def.schema, handler);
  }

  registerAuthTools(server, clientCtx);
}
