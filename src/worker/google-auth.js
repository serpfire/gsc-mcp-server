/**
 * Google sign-in for the remote MCP server.
 *
 * The Worker is the OAuth authorization server for MCP clients (via
 * @cloudflare/workers-oauth-provider) and an OAuth client of Google. The user
 * approves the MCP client on our consent page, signs in with Google, and the
 * Google access and refresh tokens are stored encrypted in the MCP grant's
 * props. Google access tokens last about an hour; tokenExchangeCallback
 * refreshes them whenever the MCP client refreshes its own token.
 */
import { AuthorizationError, OAuthError, authorizationErrorRedirect } from "@cloudflare/workers-oauth-provider";
import { consentPage, docsPage, errorPage, landingPage, privacyPage, supportPage, termsPage } from "./pages.js";
import { GSC_SCOPES } from "../utils/constants.js";

const GOOGLE_AUTHORIZE_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const GOOGLE_USERINFO_URL = "https://openidconnect.googleapis.com/v1/userinfo";
// Refresh the Google token a minute before it expires.
const EXPIRY_MARGIN_SECONDS = 60;

export function gscScopes(env) {
  const configured = (env.GSC_SCOPES ?? "").split(/[\s,]+/).filter(Boolean);
  return configured.length ? configured : [GSC_SCOPES.READONLY];
}

function describeScopes(env) {
  const scopes = gscScopes(env);
  return scopes.includes(GSC_SCOPES.READWRITE)
    ? "read and manage your Search Console data (including submitting and deleting sitemaps)"
    : "read-only access to your Search Console data";
}

function html(body, headers = new Headers(), status = 200) {
  headers.set("Content-Type", "text/html; charset=utf-8");
  return new Response(body, { status, headers });
}

function rememberOptions(env) {
  return env.CONSENT_SECRET && env.CONSENT_SECRET.length >= 32 ? { secret: env.CONSENT_SECRET } : null;
}

function base64url(bytes) {
  let binary = "";
  for (const b of new Uint8Array(bytes)) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function pkceChallenge(verifier) {
  return base64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
}

function randomVerifier() {
  return base64url(crypto.getRandomValues(new Uint8Array(48)));
}

async function redirectToGoogle(request, env, authRequest, headers) {
  const verifier = randomVerifier();
  const upstream = await env.OAUTH_PROVIDER.beginUpstream(authRequest, { data: { verifier }, headers });
  const url = new URL(GOOGLE_AUTHORIZE_URL);
  url.searchParams.set("client_id", env.GOOGLE_CLIENT_ID);
  url.searchParams.set("redirect_uri", new URL("/callback", request.url).href);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", ["openid", "email", "profile", ...gscScopes(env)].join(" "));
  url.searchParams.set("state", upstream.state);
  url.searchParams.set("code_challenge", await pkceChallenge(verifier));
  url.searchParams.set("code_challenge_method", "S256");
  // A refresh token lets the server keep working after Google's 1-hour access token expires.
  url.searchParams.set("access_type", "offline");
  url.searchParams.set("prompt", "consent");
  url.searchParams.set("include_granted_scopes", "true");
  if (env.HOSTED_DOMAIN) url.searchParams.set("hd", env.HOSTED_DOMAIN);
  upstream.headers.set("Location", url.href);
  return new Response(null, { status: 302, headers: upstream.headers });
}

function authorizationFailure(error) {
  if (error instanceof AuthorizationError) {
    if (error.redirectTo) return Response.redirect(error.redirectTo, 302);
    return html(errorPage(error.description || error.message), new Headers(), 400);
  }
  throw error;
}

async function handleAuthorizeGet(request, env) {
  const oauth = env.OAUTH_PROVIDER;
  const authRequest = await oauth.parseAuthRequest(request);
  const remember = rememberOptions(env);
  if (remember && (await oauth.isConsentRemembered(request, authRequest, remember))) {
    return redirectToGoogle(request, env, authRequest, new Headers());
  }
  const details = await oauth.describeConsent(authRequest);
  const consent = await oauth.beginConsent(authRequest);
  return html(consentPage(details, consent.handle, describeScopes(env)), consent.headers);
}

async function handleAuthorizePost(request, env) {
  const oauth = env.OAUTH_PROVIDER;
  const form = await request.formData();
  const handle = String(form.get("handle") ?? "");
  if (form.get("decision") !== "approve") {
    const denied = await oauth.denyConsent(request, handle);
    return new Response(null, { status: 302, headers: denied.headers });
  }
  const remember = rememberOptions(env);
  const approved = await oauth.approveConsent(request, handle, remember ? { remember } : undefined);
  return redirectToGoogle(request, env, approved.request, approved.headers);
}

async function exchangeCode(env, { code, verifier, redirectUri }) {
  const res = await fetch(GOOGLE_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: env.GOOGLE_CLIENT_ID,
      client_secret: env.GOOGLE_CLIENT_SECRET,
      code,
      code_verifier: verifier,
      grant_type: "authorization_code",
      redirect_uri: redirectUri,
    }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body.access_token) {
    throw new Error(`Google token exchange failed: ${body.error_description ?? body.error ?? res.status}`);
  }
  return body;
}

async function handleCallback(request, env) {
  const url = new URL(request.url);
  const { request: authRequest, data, headers } = await env.OAUTH_PROVIDER.finishUpstream(request);

  if (url.searchParams.get("error")) {
    headers.set("Location", authorizationErrorRedirect(authRequest, "access_denied"));
    return new Response(null, { status: 302, headers });
  }

  const code = url.searchParams.get("code");
  if (!code) return html(errorPage("Google did not return an authorization code."), headers, 400);

  const tokens = await exchangeCode(env, {
    code,
    verifier: data.verifier,
    redirectUri: new URL("/callback", request.url).href,
  });

  const granted = (tokens.scope ?? "").split(" ");
  const hasGscScope = gscScopes(env).some((s) => granted.includes(s)) || granted.includes(GSC_SCOPES.READWRITE);
  if (!hasGscScope) {
    return html(
      errorPage("Search Console access was not granted. Please try again and allow access to Search Console."),
      headers,
      400
    );
  }

  const userRes = await fetch(GOOGLE_USERINFO_URL, { headers: { Authorization: `Bearer ${tokens.access_token}` } });
  if (!userRes.ok) return html(errorPage("Could not read your Google profile."), headers, 502);
  const user = await userRes.json();

  const { redirectTo } = await env.OAUTH_PROVIDER.completeAuthorization({
    request: authRequest,
    userId: user.sub,
    metadata: { label: user.email ?? user.name ?? user.sub },
    scope: authRequest.scope,
    props: {
      email: user.email,
      name: user.name,
      accessToken: tokens.access_token,
      refreshToken: tokens.refresh_token,
      expiresAt: Math.floor(Date.now() / 1000) + (tokens.expires_in ?? 3600),
    },
  });
  headers.set("Location", redirectTo);
  return new Response(null, { status: 302, headers });
}

/** Handles every non-MCP route: landing page, consent page and Google callback. */
export const authHandler = {
  async fetch(request, env) {
    const url = new URL(request.url);
    try {
      if (url.pathname === "/authorize" && request.method === "GET") return await handleAuthorizeGet(request, env);
      if (url.pathname === "/authorize" && request.method === "POST") return await handleAuthorizePost(request, env);
      if (url.pathname === "/callback" && request.method === "GET") return await handleCallback(request, env);
      if (request.method === "GET") {
        const mcpUrl = new URL("/mcp", request.url).href;
        switch (url.pathname) {
          case "/":
            return html(landingPage(mcpUrl));
          case "/docs":
            return html(docsPage(mcpUrl));
          case "/privacy":
            return html(privacyPage());
          case "/terms":
            return html(termsPage());
          case "/support":
            return html(supportPage());
          case "/.well-known/openai-apps-challenge":
            // Domain verification token from the OpenAI platform (set OPENAI_APPS_CHALLENGE).
            return env.OPENAI_APPS_CHALLENGE
              ? new Response(env.OPENAI_APPS_CHALLENGE.trim(), { headers: { "Content-Type": "text/plain" } })
              : new Response("Not found", { status: 404 });
        }
      }
      return new Response("Not found", { status: 404 });
    } catch (error) {
      if (error instanceof AuthorizationError) return authorizationFailure(error);
      console.error("auth handler error", error?.message);
      return html(errorPage("Something went wrong while signing in. Please try again."), new Headers(), 500);
    }
  },
};

function accessTokenTTL(expiresAt) {
  const remaining = expiresAt - Math.floor(Date.now() / 1000) - EXPIRY_MARGIN_SECONDS;
  return Math.max(60, remaining);
}

async function refreshGoogleToken(env, refreshToken) {
  if (!refreshToken) {
    throw new OAuthError("invalid_grant", { description: "No Google refresh token is stored; sign in again." });
  }
  const res = await fetch(GOOGLE_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: env.GOOGLE_CLIENT_ID,
      client_secret: env.GOOGLE_CLIENT_SECRET,
      refresh_token: refreshToken,
      grant_type: "refresh_token",
    }),
  });
  const body = await res.json().catch(() => ({}));
  if (body.error === "invalid_grant") {
    // The user revoked access or the refresh token expired: revoke this grant so the client signs in again.
    throw new OAuthError("invalid_grant", { description: "Google access was revoked or expired." });
  }
  if (!res.ok || !body.access_token) {
    throw new OAuthError("temporarily_unavailable", { description: "Google is unavailable.", statusCode: 503 });
  }
  return body;
}

/**
 * Keeps the MCP access token's lifetime in step with Google's, and refreshes
 * the Google token whenever the MCP client uses its refresh token.
 */
export async function tokenExchangeCallback({ grantType, props, env }) {
  if (grantType === "authorization_code") {
    return { accessTokenTTL: accessTokenTTL(props.expiresAt) };
  }
  if (grantType === "refresh_token") {
    const google = await refreshGoogleToken(env, props.refreshToken);
    const expiresAt = Math.floor(Date.now() / 1000) + (google.expires_in ?? 3600);
    return {
      newProps: {
        ...props,
        accessToken: google.access_token,
        // Google normally keeps the same refresh token; store a new one if it sends one.
        refreshToken: google.refresh_token ?? props.refreshToken,
        expiresAt,
      },
      accessTokenTTL: accessTokenTTL(expiresAt),
    };
  }
}
