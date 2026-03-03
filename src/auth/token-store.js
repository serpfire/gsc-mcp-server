import { readFileSync, writeFileSync, mkdirSync, existsSync, unlinkSync } from "node:fs";
import { join, dirname } from "node:path";
import { homedir } from "node:os";
import { logger } from "../utils/logger.js";

const DEFAULT_TOKEN_PATH = join(homedir(), ".gsc-mcp", "tokens.json");

function getTokenPath() {
  return process.env.GSC_TOKEN_PATH ?? DEFAULT_TOKEN_PATH;
}

export function loadTokens() {
  const tokenPath = getTokenPath();
  try {
    if (!existsSync(tokenPath)) return null;
    const data = JSON.parse(readFileSync(tokenPath, "utf8"));
    logger.debug("Loaded stored tokens", { path: tokenPath });
    return data;
  } catch (error) {
    logger.warn("Failed to load tokens, will re-authenticate", {
      message: error.message,
    });
    return null;
  }
}

export function saveTokens(tokens) {
  const tokenPath = getTokenPath();
  const dir = dirname(tokenPath);
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true, mode: 0o700 });
  }
  writeFileSync(tokenPath, JSON.stringify(tokens, null, 2), { mode: 0o600 });
  logger.info("Tokens saved", { path: tokenPath });
}

export function clearTokens() {
  const tokenPath = getTokenPath();
  try {
    if (existsSync(tokenPath)) {
      unlinkSync(tokenPath);
      logger.info("Tokens cleared", { path: tokenPath });
    }
  } catch (error) {
    logger.warn("Failed to clear tokens", { message: error.message });
  }
}
