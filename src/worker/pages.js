import { BRAND, SERVER_TITLE, SERVER_DESCRIPTION } from "../brand.js";

export const escapeHtml = (value) =>
  String(value ?? "").replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

function presentedBy() {
  const name = escapeHtml(BRAND.presentedBy);
  return BRAND.presentedByUrl
    ? `Presented by <a href="${escapeHtml(BRAND.presentedByUrl)}" rel="noopener">${name}</a>`
    : `Presented by <strong>${name}</strong>`;
}

function layout(title, body) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>
  :root { color-scheme: light dark; --fg:#1b1f24; --muted:#5b6470; --bg:#f7f8fa; --card:#fff; --line:#e3e6ea; --accent:#1a73e8; }
  @media (prefers-color-scheme: dark) { :root { --fg:#e8eaed; --muted:#9aa0a6; --bg:#111315; --card:#1b1e21; --line:#2c3035; --accent:#8ab4f8; } }
  * { box-sizing: border-box; }
  body { margin:0; font:16px/1.55 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif; color:var(--fg); background:var(--bg); }
  main { max-width:640px; margin:48px auto; padding:0 20px; }
  .card { background:var(--card); border:1px solid var(--line); border-radius:12px; padding:28px; }
  h1 { font-size:1.45rem; margin:0 0 4px; }
  .brand { color:var(--muted); margin:0 0 20px; font-size:.95rem; }
  a { color:var(--accent); }
  code { background:var(--bg); border:1px solid var(--line); border-radius:6px; padding:2px 6px; font-size:.9em; word-break:break-all; }
  .warn { border-left:3px solid #e37400; padding:8px 12px; background:var(--bg); }
  .actions { display:flex; gap:12px; margin-top:24px; }
  button { font:inherit; padding:10px 18px; border-radius:8px; border:1px solid var(--line); background:var(--card); color:var(--fg); cursor:pointer; }
  button.primary { background:var(--accent); border-color:var(--accent); color:#fff; }
  ul { padding-left:20px; }
  footer { color:var(--muted); font-size:.85rem; margin-top:20px; text-align:center; }
</style>
</head>
<body><main>${body}<footer>${presentedBy()}</footer></main></body>
</html>`;
}

export function landingPage(mcpUrl) {
  return layout(
    SERVER_TITLE,
    `<div class="card">
  <h1>${escapeHtml(BRAND.productName)}</h1>
  <p class="brand">${presentedBy()}</p>
  <p>${escapeHtml(SERVER_DESCRIPTION)}</p>
  <p>Add this remote MCP server to Claude or any MCP client that supports OAuth:</p>
  <p><code>${escapeHtml(mcpUrl)}</code></p>
  <p>You'll be asked to sign in with the Google account that has access to your Search Console properties.</p>
  <ul>
    <li>Search performance: clicks, impressions, CTR, position</li>
    <li>Generative AI performance: AI Overviews and AI Mode traffic</li>
    <li>URL inspection and sitemaps</li>
  </ul>
</div>`
  );
}

export function consentPage(details, handle, scopesDescription) {
  const name = escapeHtml(details.clientName);
  const origin = details.clientDomain
    ? `Published by <strong>${escapeHtml(details.clientDomain)}</strong>.`
    : "This app registered itself, so its name is not verified.";
  return layout(
    `Authorize ${details.clientName}`,
    `<div class="card">
  <h1>Allow ${name} to use your Search Console data?</h1>
  <p class="brand">${escapeHtml(SERVER_TITLE)}</p>
  <p>${origin} Access will be sent to <strong>${escapeHtml(details.redirectHost)}</strong>.</p>
  ${details.redirectIsLoopback ? '<p class="warn"><strong>This sends access to an app on your computer.</strong> Continue only if you just started signing in from it.</p>' : ""}
  <p>Next you'll sign in with Google and grant: ${escapeHtml(scopesDescription)}.</p>
  <form method="post">
    <input type="hidden" name="handle" value="${escapeHtml(handle)}">
    <div class="actions">
      <button class="primary" name="decision" value="approve">Continue with Google</button>
      <button name="decision" value="deny">Cancel</button>
    </div>
  </form>
</div>`
  );
}

export function errorPage(message) {
  return layout("Sign-in failed", `<div class="card"><h1>Sign-in failed</h1><p>${escapeHtml(message)}</p></div>`);
}
