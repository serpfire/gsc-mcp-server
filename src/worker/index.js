/**
 * Cloudflare Workers entry point: the GSC MCP server as a remote MCP server
 * with Google sign-in. Presented by SEOLoop.
 *
 * Routes:
 *   /mcp                                   MCP endpoint (Streamable HTTP), requires an OAuth token
 *   /authorize, /token, /register          OAuth for MCP clients (workers-oauth-provider)
 *   /callback                              Google OAuth redirect URI
 *   /.well-known/oauth-*                   OAuth discovery metadata
 *   /                                      Landing page
 */
import { env } from "cloudflare:workers";
import OAuthProvider from "@cloudflare/workers-oauth-provider";
import { authHandler, tokenExchangeCallback } from "./google-auth.js";
import { mcpApiHandler } from "./mcp.js";
import { SERVER_TITLE } from "../brand.js";

export default new OAuthProvider({
  apiRoute: "/mcp",
  apiHandler: mcpApiHandler,
  defaultHandler: authHandler,
  authorizeEndpoint: "/authorize",
  tokenEndpoint: "/token",
  clientRegistrationEndpoint: "/register",
  tokenExchangeCallback,
  // The URL MCP clients connect to; every token is bound to it.
  resourceMetadata: { resource: env.MCP_RESOURCE, resource_name: SERVER_TITLE },
});
