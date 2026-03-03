import { createServiceAccountAuth } from "./service-account.js";
import { createOAuthAuth } from "./oauth.js";

/**
 * Auto-detect authentication mode from environment variables.
 *
 * Priority:
 * 1. GSC_SERVICE_ACCOUNT_KEY_PATH set → service_account
 * 2. GSC_OAUTH_CLIENT_ID set          → oauth
 * 3. GSC_AUTH_MODE explicitly set      → honor it (backward compat)
 * 4. fallback                          → oauth
 */
export function detectAuthMode() {
  if (process.env.GSC_SERVICE_ACCOUNT_KEY_PATH) {
    return "service_account";
  }
  if (process.env.GSC_OAUTH_CLIENT_ID) {
    return "oauth";
  }
  if (process.env.GSC_AUTH_MODE) {
    return process.env.GSC_AUTH_MODE;
  }
  return "oauth";
}

export async function createAuth() {
  const mode = detectAuthMode();

  switch (mode) {
    case "service_account":
      return createServiceAccountAuth();
    case "oauth":
      return await createOAuthAuth();
    default:
      throw new Error(
        `Invalid auth mode: "${mode}". ` +
          "Set GSC_OAUTH_CLIENT_ID + GSC_OAUTH_CLIENT_SECRET for OAuth, " +
          "or GSC_SERVICE_ACCOUNT_KEY_PATH for service account."
      );
  }
}
