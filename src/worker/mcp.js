import { McpServer, createMcpHandler } from "@modelcontextprotocol/server";
import { createFetchGscClient } from "../gsc/fetch-client.js";
import { registerCoreTools, addTool } from "../tools/register.js";
import { listSites } from "../gsc/sites.js";
import { serverInfo, SERVER_INSTRUCTIONS, BRAND } from "../brand.js";
import { GscError } from "../utils/errors.js";

function propsFrom(ctx) {
  return ctx?.authInfo?.extra?.props ?? {};
}

/** Builds a fresh MCP server for one request, using the signed-in user's Google token. */
function createWorkerServer(ctx) {
  const props = propsFrom(ctx);
  const server = new McpServer(serverInfo(), { instructions: SERVER_INSTRUCTIONS });

  const client = createFetchGscClient(async () => {
    if (!props.accessToken) {
      throw new GscError("Not signed in with Google. Reconnect this MCP server to sign in again.", {
        code: "UNAUTHENTICATED",
        statusCode: 401,
      });
    }
    return props.accessToken;
  });
  const clientCtx = { get: () => client, set: () => {} };

  registerCoreTools(server, clientCtx);

  addTool(
    server,
    "whoami",
    `Show which Google account this ${BRAND.productName} (presented by ${BRAND.presentedBy}) is signed in with.`,
    undefined,
    async () => ({
      content: [{ type: "text", text: JSON.stringify({ email: props.email ?? null, name: props.name ?? null }, null, 2) }],
    })
  );

  server.registerResource(
    "verified-sites",
    "sites://list",
    { description: "All verified sites in Google Search Console.", mimeType: "application/json" },
    async () => {
      let text;
      try {
        text = JSON.stringify(await listSites(client), null, 2);
      } catch (error) {
        text = JSON.stringify({ error: error.message });
      }
      return { contents: [{ uri: "sites://list", mimeType: "application/json", text }] };
    }
  );

  return server;
}

const handler = createMcpHandler(createWorkerServer);

/** The OAuth provider's API handler: ctx.props holds the decrypted grant props. */
export const mcpApiHandler = {
  fetch(request, env, ctx) {
    const props = ctx.props ?? {};
    return handler.fetch(request, {
      authInfo: {
        token: props.accessToken ?? "",
        clientId: "mcp-client",
        scopes: [],
        extra: { props },
      },
    });
  },
};
