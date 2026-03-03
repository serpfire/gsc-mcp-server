import { google } from "googleapis";
import { GSC_SCOPES } from "../utils/constants.js";
import { logger } from "../utils/logger.js";

export function createServiceAccountAuth() {
  const keyFilePath = process.env.GSC_SERVICE_ACCOUNT_KEY_PATH;
  if (!keyFilePath) {
    throw new Error(
      "GSC_SERVICE_ACCOUNT_KEY_PATH environment variable is required for service_account auth mode"
    );
  }

  const scopeOverride = process.env.GSC_API_SCOPES;
  const scopes = scopeOverride
    ? scopeOverride.split(",").map((s) => s.trim())
    : [GSC_SCOPES.READONLY];

  logger.info("Creating service account auth", { keyFilePath, scopes });

  return new google.auth.GoogleAuth({
    keyFile: keyFilePath,
    scopes,
  });
}
