import { analysisToolDefinitions } from "./analysis-definitions.js";
import { wrapAnalysisHandler } from "./middleware.js";
import { registerCoreTools, getLimiter, addTool } from "./register.js";
import { registerAuthTools } from "./auth.js";

export function registerTools(server, clientCtx, db) {
  registerCoreTools(server, clientCtx);

  for (const def of analysisToolDefinitions) {
    const limiter = def.rateLimit ? getLimiter(def.rateLimit) : null;
    const handler = wrapAnalysisHandler(def.handler, clientCtx, db, limiter);
    addTool(server, def.name, def.description, def.schema, handler);
  }

  registerAuthTools(server, clientCtx);
}
