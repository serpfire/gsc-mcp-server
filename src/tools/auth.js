import { clearTokens } from "../auth/token-store.js";
import { createOAuthAuth } from "../auth/oauth.js";
import { detectAuthMode } from "../auth/index.js";
import { createGscClient } from "../gsc/client.js";
import { toMcpError } from "../utils/errors.js";
import { logger } from "../utils/logger.js";

export function registerAuthTools(server, clientCtx) {
  if (detectAuthMode() !== "oauth") return;

  server.tool(
    "switch_account",
    "Switch Google account. Clears stored tokens and opens a browser to sign in with a different account.",
    async () => {
      try {
        logger.info("Switching Google account");
        clearTokens();
        const auth = await createOAuthAuth();
        clientCtx.set(createGscClient(auth));
        return {
          content: [{ type: "text", text: "Successfully switched Google account." }],
        };
      } catch (error) {
        return toMcpError(error);
      }
    }
  );
}
