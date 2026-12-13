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
  h2 { font-size:1.05rem; margin:22px 0 6px; }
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
  <p><a href="/docs">Docs</a> · <a href="/privacy">Privacy</a> · <a href="/terms">Terms</a> · <a href="/support">Support</a></p>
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

function contactLine() {
  return BRAND.supportEmail
    ? `<a href="mailto:${escapeHtml(BRAND.supportEmail)}">${escapeHtml(BRAND.supportEmail)}</a>`
    : `the ${escapeHtml(BRAND.companyName)} team`;
}

function nav() {
  return `<p class="brand"><a href="/">Home</a> · <a href="/docs">Docs</a> · <a href="/privacy">Privacy</a> · <a href="/terms">Terms</a> · <a href="/support">Support</a></p>`;
}

const UPDATED = "December 13, 2026";

export function privacyPage() {
  const company = escapeHtml(BRAND.companyName);
  return layout(
    `Privacy Policy, ${BRAND.productName}`,
    `<div class="card">
  <h1>Privacy Policy</h1>
  ${nav()}
  <p>Last updated ${UPDATED}. This policy covers the ${escapeHtml(BRAND.productName)} (the "Service"), operated by ${company}. The Service lets AI assistants such as Claude and ChatGPT read your Google Search Console data on your behalf.</p>
  <h2>What we collect</h2>
  <ul>
    <li><strong>Google account basics:</strong> your Google account ID, email address and name, used to identify your connection.</li>
    <li><strong>Google OAuth tokens:</strong> an access token and refresh token that let the Service call the Search Console API for you. They are stored encrypted.</li>
    <li><strong>AI client registration:</strong> the name and redirect address of the AI app you connect (for example Claude), needed for sign-in.</li>
    <li><strong>Operational logs:</strong> request metadata and error messages, kept by our hosting provider for troubleshooting.</li>
  </ul>
  <h2>How we use Search Console data</h2>
  <p>When your AI assistant calls a tool, the Service fetches the requested Search Console data from Google and returns it to that assistant. We do not store your Search Console data, sell it, use it for advertising, or use it to train AI models.</p>
  <h2>Google API Services User Data Policy</h2>
  <p>The Service's use and transfer of information received from Google APIs adheres to the <a href="https://developers.google.com/terms/api-services-user-data-policy">Google API Services User Data Policy</a>, including the Limited Use requirements. By default the Service requests read-only Search Console access.</p>
  <h2>Sharing</h2>
  <p>We share data only with: Google, to make the API calls you request; Cloudflare, which hosts the Service; and the AI assistant you connected, which receives the results of the tools it calls. We do not share data with anyone else.</p>
  <h2>Retention and deletion</h2>
  <p>Tokens and account basics are kept while your connection is active. Disconnecting the connector in your AI app stops its use. You can revoke the Service's access at any time in your <a href="https://myaccount.google.com/permissions">Google account permissions</a>, after which stored tokens stop working and are deleted when they expire. To ask us to delete your data sooner, contact ${contactLine()}.</p>
  <h2>Security</h2>
  <p>Traffic is encrypted with HTTPS. OAuth tokens are stored encrypted, and access tokens issued to AI apps are stored only as hashes.</p>
  <h2>Contact</h2>
  <p>Questions about this policy: ${contactLine()}.</p>
</div>`
  );
}

export function termsPage() {
  const company = escapeHtml(BRAND.companyName);
  return layout(
    `Terms of Service, ${BRAND.productName}`,
    `<div class="card">
  <h1>Terms of Service</h1>
  ${nav()}
  <p>Last updated ${UPDATED}. By using the ${escapeHtml(BRAND.productName)} (the "Service"), operated by ${company}, you agree to these terms.</p>
  <h2>The Service</h2>
  <p>The Service connects AI assistants to your Google Search Console account so they can read search performance data, inspect URLs and manage sitemaps on your behalf. You must have access to the Search Console properties you query, and you're responsible for actions you ask your assistant to take.</p>
  <h2>Acceptable use</h2>
  <p>Don't use the Service to access data you aren't authorized to access, to overload Google's APIs, or in violation of Google's terms or applicable law.</p>
  <h2>Third-party services</h2>
  <p>The Service relies on Google Search Console, Cloudflare and the AI assistant you choose. Their terms also apply, and we aren't responsible for their availability or accuracy.</p>
  <h2>No warranty</h2>
  <p>The Service is provided "as is", without warranties of any kind. Search data comes from Google and may be incomplete or delayed.</p>
  <h2>Limitation of liability</h2>
  <p>To the extent permitted by law, ${company} is not liable for indirect or consequential damages arising from use of the Service.</p>
  <h2>Changes and termination</h2>
  <p>We may update these terms or the Service. You can stop using the Service at any time by disconnecting it and revoking access in your Google account.</p>
  <h2>Contact</h2>
  <p>${contactLine()}</p>
</div>`
  );
}

export function supportPage() {
  return layout(
    `Support, ${BRAND.productName}`,
    `<div class="card">
  <h1>Support</h1>
  ${nav()}
  <p>Need help with the ${escapeHtml(BRAND.productName)}? Contact ${contactLine()}.</p>
  <h2>Common fixes</h2>
  <ul>
    <li><strong>"No sites found":</strong> the Google account you signed in with has no Search Console access. Disconnect and reconnect with the right account.</li>
    <li><strong>Sign-in keeps failing:</strong> remove the Service from your <a href="https://myaccount.google.com/permissions">Google account permissions</a>, then reconnect.</li>
    <li><strong>No generative AI data:</strong> Google's AI performance data starts on May 18, 2026, and sites with no AI Overviews or AI Mode impressions return no rows.</li>
  </ul>
</div>`
  );
}

export function docsPage(mcpUrl) {
  return layout(
    `Documentation, ${BRAND.productName}`,
    `<div class="card">
  <h1>Documentation</h1>
  ${nav()}
  <h2>Connect</h2>
  <p>Add this URL as a connector in Claude or ChatGPT: <code>${escapeHtml(mcpUrl)}</code>. You'll approve the connection and sign in with the Google account that has access to your Search Console properties. A Google account with Search Console access is all you need.</p>
  <h2>Tools</h2>
  <ul>
    <li><strong>List Search Console properties</strong> and <strong>Get Search Console property</strong>: see the sites, domain properties and platform properties you can access.</li>
    <li><strong>Query search performance</strong>: clicks, impressions, CTR and position by query, page, date, country, device or search appearance.</li>
    <li><strong>Query generative AI performance</strong>, <strong>Compare AI vs. overall performance</strong>, <strong>Generative AI performance overview</strong>: traffic from Google's AI Overviews and AI Mode.</li>
    <li><strong>Inspect URL index status</strong>: crawl, index and rich result status for one URL.</li>
    <li><strong>List sitemaps</strong>, <strong>Get sitemap details</strong>, <strong>Submit sitemap</strong>, <strong>Delete sitemap</strong>. Submitting and deleting require write access, which this server doesn't request by default.</li>
    <li><strong>Show signed-in Google account</strong>.</li>
  </ul>
  <h2>Example prompts</h2>
  <ul>
    <li>"Which of my sites got the most clicks last month?"</li>
    <li>"How much of example.com's search traffic came from AI Overviews and AI Mode in the last 28 days?"</li>
    <li>"Which pages get the most clicks from Google's AI features, and how does that compare with overall search?"</li>
    <li>"Is https://example.com/pricing indexed?"</li>
  </ul>
  <h2>Limits</h2>
  <ul>
    <li>Search Console keeps about 16 months of performance data. Generative AI data starts on May 18, 2026, with no query breakdown or average position.</li>
    <li>URL inspection is limited by Google to 2,000 requests per day per property.</li>
    <li>Recent data can be 2 to 3 days behind.</li>
  </ul>
  <h2>Privacy and support</h2>
  <p>See the <a href="/privacy">Privacy Policy</a>, <a href="/terms">Terms</a> and <a href="/support">Support</a>.</p>
</div>`
  );
}
