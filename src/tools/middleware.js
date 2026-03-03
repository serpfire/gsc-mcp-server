import { toMcpError } from "../utils/errors.js";
import { logger } from "../utils/logger.js";

/**
 * Wraps a GSC handler function with rate limiting, error handling, and response formatting.
 * This is the single pattern that every tool follows — extracted once, used everywhere.
 */
export function wrapHandler(gscFn, clientCtx, limiter) {
  return async (params) => {
    try {
      if (limiter) limiter.check();
      logger.debug("Tool call", { fn: gscFn.name, params });
      const result = await gscFn(clientCtx.get(), params);
      return {
        content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
      };
    } catch (error) {
      return toMcpError(error);
    }
  };
}

/**
 * Wraps an analysis handler function that needs both the GSC client and SQLite db.
 * Analysis tools receive { client, db } as their first argument.
 */
export function wrapAnalysisHandler(analysisFn, clientCtx, db, limiter) {
  return async (params) => {
    try {
      if (limiter) limiter.check();
      logger.debug("Analysis tool call", { fn: analysisFn.name, params });
      const result = await analysisFn({ client: clientCtx.get(), db }, params);
      return {
        content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
      };
    } catch (error) {
      return toMcpError(error);
    }
  };
}
