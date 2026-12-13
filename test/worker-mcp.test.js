import { test } from "node:test";
import assert from "node:assert/strict";
import { mcpApiHandler } from "../src/worker/mcp.js";

const realFetch = globalThis.fetch;

async function rpc(method, params, id = 1) {
  const res = await mcpApiHandler.fetch(
    new Request("http://localhost/mcp", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        "mcp-protocol-version": "2025-06-18",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
    }),
    {},
    { props: { accessToken: "google-token", email: "user@example.com" } }
  );
  const text = await res.text();
  const json = text.startsWith("{") ? text : text.split("\n").find((l) => l.startsWith("data:")).slice(5);
  return JSON.parse(json);
}

test("worker MCP server lists branded info and generative AI tools, and calls the API with the user's token", async (t) => {
  const seen = [];
  globalThis.fetch = async (url, init) => {
    seen.push({ url: String(url), init });
    return new Response(JSON.stringify({ rows: [{ keys: ["/a"], clicks: 3, impressions: 30, ctr: 0.1 }] }), {
      headers: { "content-type": "application/json" },
    });
  };
  t.after(() => { globalThis.fetch = realFetch; });

  const init = await rpc("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "test", version: "1" },
  });
  assert.match(init.result.serverInfo.title, /presented by SEOLoop/);
  assert.match(init.result.instructions, /SEOLoop/);

  const list = await rpc("tools/list", {}, 2);
  const names = list.result.tools.map((tool) => tool.name);
  for (const name of ["query_generative_ai_performance", "compare_generative_ai_vs_overall", "get_generative_ai_overview", "query_search_analytics", "list_sites", "whoami"]) {
    assert.ok(names.includes(name), `missing tool ${name}`);
  }

  for (const tool of list.result.tools) {
    assert.ok(tool.annotations?.title, `${tool.name} has no title`);
    assert.equal(typeof tool.annotations.readOnlyHint, "boolean", `${tool.name} has no readOnlyHint`);
    assert.doesNotMatch(tool.description, /SEOLoop/, `${tool.name} description promotes a brand`);
  }
  const del = list.result.tools.find((tool) => tool.name === "delete_sitemap");
  assert.equal(del.annotations.destructiveHint, true);

  const call = await rpc("tools/call", {
    name: "query_generative_ai_performance",
    arguments: { siteUrl: "sc-domain:example.com", startDate: "2026-11-01", endDate: "2026-11-30", dimensions: ["page"] },
  }, 3);
  assert.ok(!call.result.isError, call.result.content?.[0]?.text);
  const payload = JSON.parse(call.result.content[0].text);
  assert.equal(payload.rows[0].page, "/a");

  const api = seen.find((s) => s.url.includes("searchAnalytics/query"));
  assert.equal(api.url, "https://searchconsole.googleapis.com/webmasters/v3/sites/sc-domain%3Aexample.com/searchAnalytics/query");
  assert.equal(api.init.headers.Authorization, "Bearer google-token");
  assert.equal(JSON.parse(api.init.body).scope, "generativeAi");
});
