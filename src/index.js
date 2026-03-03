#!/usr/bin/env node

import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createAuth } from "./auth/index.js";
import { createGscClient } from "./gsc/client.js";
import { createDatabase } from "./db/connection.js";
import { createServer } from "./server.js";
import { logger } from "./utils/logger.js";

function formatStartupError(error) {
  const message = error?.message ?? "Unknown error";
  const lines = [
    "Failed to start GSC MCP Server.",
    "",
    `Error: ${message}`,
    "",
    "To fix this, configure one of the following authentication methods:",
    "",
    "  OAuth (recommended for individual users):",
    "    Set GSC_OAUTH_CLIENT_ID and GSC_OAUTH_CLIENT_SECRET",
    "    Then run: npm run setup",
    "",
    "  Service Account (for automation):",
    "    Set GSC_SERVICE_ACCOUNT_KEY_PATH to your key file path",
  ];
  return lines.join("\n");
}

async function main() {
  try {
    logger.info("Starting GSC MCP Server");

    const auth = await createAuth();
    const gscClient = createGscClient(auth);
    const db = createDatabase();
    const server = createServer(gscClient, db);

    const transport = new StdioServerTransport();
    await server.connect(transport);

    logger.info("GSC MCP Server connected via stdio");
  } catch (error) {
    const formatted = formatStartupError(error);
    process.stderr.write(formatted + "\n");
    logger.error("Server startup failed", { message: error.message });
    process.exit(1);
  }
}

main();
