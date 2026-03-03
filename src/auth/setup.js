#!/usr/bin/env node

/**
 * Standalone OAuth setup script. Run this BEFORE starting the MCP server
 * to complete the browser-based authentication flow and store tokens.
 *
 * Usage: node src/auth/setup.js
 *    or: npm run setup
 */

import { detectAuthMode } from "./index.js";
import { createOAuthAuth } from "./oauth.js";
import { loadTokens } from "./token-store.js";
import { logger } from "../utils/logger.js";

async function main() {
  const mode = detectAuthMode();
  if (mode !== "oauth") {
    process.stderr.write(
      `Detected auth mode: "${mode}". This setup script is only for OAuth mode.\n` +
        "To use OAuth, set GSC_OAUTH_CLIENT_ID and GSC_OAUTH_CLIENT_SECRET.\n"
    );
    process.exit(1);
  }

  const existing = loadTokens();
  if (existing?.refresh_token) {
    process.stderr.write(
      "Existing tokens found. Re-authenticating will replace them.\n"
    );
  }

  try {
    await createOAuthAuth();
    process.stderr.write("\nSetup complete. You can now start the MCP server.\n");
    process.exit(0);
  } catch (error) {
    logger.error("Setup failed", { message: error.message });
    process.exit(1);
  }
}

main();
