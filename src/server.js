import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { registerTools } from "./tools/index.js";
import { registerResources } from "./resources.js";
import { registerPrompts } from "./prompts.js";

function createClientContext(initialClient) {
  const ctx = { client: initialClient };
  return {
    get: () => ctx.client,
    set: (newClient) => { ctx.client = newClient; },
  };
}

export function createServer(gscClient, db) {
  const server = new McpServer({
    name: "gsc-mcp-server",
    version: "1.0.0",
  });

  const clientCtx = createClientContext(gscClient);

  registerTools(server, clientCtx, db);
  registerResources(server, clientCtx);
  registerPrompts(server);

  return server;
}
