import { google } from "googleapis";
import { createServer } from "node:http";
import { URL } from "node:url";
import { logger } from "../utils/logger.js";
import { openInBrowser } from "../utils/open-url.js";
import { GSC_SCOPES } from "../utils/constants.js";
import { loadTokens, saveTokens, clearTokens } from "./token-store.js";

const REDIRECT_PORT = 3847;
const REDIRECT_URI = `http://localhost:${REDIRECT_PORT}/callback`;

function getScopes() {
  const override = process.env.GSC_API_SCOPES;
  return override
    ? override.split(",").map((s) => s.trim())
    : [GSC_SCOPES.READONLY];
}

export function buildOAuthClient() {
  const clientId = process.env.GSC_OAUTH_CLIENT_ID;
  const clientSecret = process.env.GSC_OAUTH_CLIENT_SECRET;

  if (!clientId || !clientSecret) {
    throw new Error(
      "GSC_OAUTH_CLIENT_ID and GSC_OAUTH_CLIENT_SECRET environment variables are required for OAuth mode."
    );
  }

  return new google.auth.OAuth2(clientId, clientSecret, REDIRECT_URI);
}

function isTokenRevokedError(error) {
  const message = error?.message ?? "";
  const description = error?.response?.data?.error_description ?? "";
  const errorCode = error?.response?.data?.error ?? "";

  return (
    message.includes("invalid_grant") ||
    message.includes("Token has been expired or revoked") ||
    description.includes("Token has been expired or revoked") ||
    errorCode === "invalid_grant"
  );
}

function waitForAuthCode(authUrl) {
  return new Promise((resolve, reject) => {
    const server = createServer((req, res) => {
      try {
        const url = new URL(req.url, `http://localhost:${REDIRECT_PORT}`);
        if (url.pathname !== "/callback") {
          res.writeHead(404);
          res.end("Not found");
          return;
        }

        const code = url.searchParams.get("code");
        const error = url.searchParams.get("error");

        if (error) {
          res.writeHead(200, { "Content-Type": "text/html" });
          res.end("<h1>Authentication failed</h1><p>You can close this tab.</p>");
          server.close();
          reject(new Error(`OAuth error: ${error}`));
          return;
        }

        if (!code) {
          res.writeHead(400, { "Content-Type": "text/html" });
          res.end("<h1>Missing authorization code</h1>");
          return;
        }

        res.writeHead(200, { "Content-Type": "text/html" });
        res.end(
          "<h1>Authenticated!</h1><p>You can close this tab and return to Claude Code.</p>"
        );
        server.close();
        resolve(code);
      } catch (err) {
        server.close();
        reject(err);
      }
    });

    server.listen(REDIRECT_PORT, () => {
      logger.info(`OAuth callback server listening on port ${REDIRECT_PORT}`);
      logger.info(`Open this URL to authenticate:\n${authUrl}`);

      openInBrowser(authUrl);
    });

    server.on("error", (err) => {
      if (err.code === "EADDRINUSE") {
        reject(
          new Error(
            `Port ${REDIRECT_PORT} is in use. Close the other process or set a different port.`
          )
        );
      } else {
        reject(err);
      }
    });

    setTimeout(() => {
      server.close();
      reject(new Error("OAuth authentication timed out after 5 minutes"));
    }, 300_000);
  });
}

function registerTokenListener(oauth2Client) {
  oauth2Client.removeAllListeners("tokens");
  oauth2Client.on("tokens", (newTokens) => {
    const current = loadTokens() ?? {};
    saveTokens({ ...current, ...newTokens });
  });
}

async function runBrowserAuthFlow(oauth2Client) {
  const authUrl = oauth2Client.generateAuthUrl({
    access_type: "offline",
    prompt: "consent",
    scope: getScopes(),
  });

  const code = await waitForAuthCode(authUrl);
  const { tokens } = await oauth2Client.getToken(code);
  oauth2Client.setCredentials(tokens);
  saveTokens(tokens);
  registerTokenListener(oauth2Client);

  logger.info("OAuth authentication complete");
  return tokens;
}

function wrapWithRecovery(oauth2Client) {
  const originalGetAccessToken = oauth2Client.getAccessToken.bind(oauth2Client);

  oauth2Client.getAccessToken = async () => {
    try {
      return await originalGetAccessToken();
    } catch (error) {
      if (!isTokenRevokedError(error)) {
        throw error;
      }

      logger.warn("Token revoked or expired, attempting automatic re-authentication");
      clearTokens();

      try {
        await runBrowserAuthFlow(oauth2Client);
        return await originalGetAccessToken();
      } catch (reAuthError) {
        throw new Error(
          "Automatic re-authentication failed. " +
            "Please run the switch_account tool or restart the MCP server to re-authenticate. " +
            `Original error: ${error.message}`
        );
      }
    }
  };

  return oauth2Client;
}

export async function createOAuthAuth() {
  const oauth2Client = buildOAuthClient();

  // Check for explicit refresh token in env (direct mode)
  const envRefreshToken = process.env.GSC_OAUTH_REFRESH_TOKEN;
  if (envRefreshToken) {
    logger.info("Using refresh token from environment variable");
    oauth2Client.setCredentials({ refresh_token: envRefreshToken });
    return wrapWithRecovery(oauth2Client);
  }

  // Check for stored tokens
  const stored = loadTokens();
  if (stored?.refresh_token) {
    logger.info("Using stored refresh token");
    oauth2Client.setCredentials(stored);

    registerTokenListener(oauth2Client);

    return wrapWithRecovery(oauth2Client);
  }

  // No tokens — run interactive browser flow
  logger.info("No stored tokens found, starting browser authentication flow");
  await runBrowserAuthFlow(oauth2Client);
  return wrapWithRecovery(oauth2Client);
}
