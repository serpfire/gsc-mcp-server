import { test } from "node:test";
import assert from "node:assert/strict";
import {
  queryGenerativeAiPerformance,
  compareGenerativeAiToOverall,
  getGenerativeAiOverview,
  resolveGenerativeAiRange,
} from "../src/gsc/generative-ai.js";

function fakeClient(respond) {
  const calls = [];
  return {
    calls,
    searchanalytics: {
      query: async (req) => {
        calls.push(req);
        return { data: { rows: respond(req.requestBody) } };
      },
    },
  };
}

test("resolveGenerativeAiRange moves start dates before 2026-05-18", () => {
  assert.deepEqual(resolveGenerativeAiRange("2026-06-01", "2026-06-30"), { startDate: "2026-06-01", endDate: "2026-06-30" });
  const r = resolveGenerativeAiRange("2026-01-01", "2026-06-30");
  assert.equal(r.startDate, "2026-05-18");
  assert.match(r.warning, /2026-05-18/);
  assert.throws(() => resolveGenerativeAiRange("2026-01-01", "2026-03-01"), /starts on 2026-05-18/);
  assert.throws(() => resolveGenerativeAiRange("2026-07-01", "2026-06-01"), /on or after/);
});

test("queryGenerativeAiPerformance sends scope generativeAi and names rows", async () => {
  const client = fakeClient(() => [{ keys: ["https://a.com/x"], clicks: 5, impressions: 100, ctr: 0.05 }]);
  const res = await queryGenerativeAiPerformance(client, {
    siteUrl: "sc-domain:a.com",
    startDate: "2026-11-01",
    endDate: "2026-11-30",
    dimensions: ["page"],
    filters: [{ dimension: "country", operator: "equals", expression: "USA" }],
  });
  const body = client.calls[0].requestBody;
  assert.equal(body.scope, "generativeAi");
  assert.equal(body.type, "web");
  assert.deepEqual(body.dimensions, ["page"]);
  assert.equal(body.dimensionFilterGroups[0].filters[0].expression, "USA");
  assert.deepEqual(res.rows, [{ page: "https://a.com/x", clicks: 5, impressions: 100, ctr: 0.05 }]);
});

test("queryGenerativeAiPerformance rejects unsupported types", async () => {
  const client = fakeClient(() => []);
  await assert.rejects(
    queryGenerativeAiPerformance(client, { siteUrl: "x", startDate: "2026-11-01", endDate: "2026-11-02", type: "image" }),
    /supports type/
  );
});

test("compareGenerativeAiToOverall computes AI share per page", async () => {
  const client = fakeClient((body) =>
    body.scope === "generativeAi"
      ? [{ keys: ["/a"], clicks: 10, impressions: 200 }, { keys: ["/b"], clicks: 1, impressions: 50 }]
      : [{ keys: ["/a"], clicks: 40, impressions: 1000 }]
  );
  const res = await compareGenerativeAiToOverall(client, {
    siteUrl: "x", startDate: "2026-11-01", endDate: "2026-11-30", dimension: "page",
  });
  assert.equal(client.calls.length, 2);
  assert.equal(res.rows[0].page, "/a");
  assert.equal(res.rows[0].aiShareOfClicks, 0.25);
  assert.equal(res.rows[0].aiShareOfImpressions, 0.2);
  assert.equal(res.rows[1].overall, null);
  assert.equal(res.rows[1].aiShareOfClicks, null);
});

test("getGenerativeAiOverview returns totals, share, previous period and trend", async () => {
  const client = fakeClient((body) => {
    const ai = body.scope === "generativeAi";
    if (body.dimensions?.[0] === "page") return [{ keys: ["/a"], clicks: 7, impressions: 70 }];
    if (body.dimensions?.[0] === "date") return [{ keys: ["2026-11-02"], clicks: 2, impressions: 20 }, { keys: ["2026-11-01"], clicks: 1, impressions: 10 }];
    if (body.startDate === "2026-10-02") return [{ clicks: 5, impressions: 50 }];
    return ai ? [{ clicks: 10, impressions: 100 }] : [{ clicks: 100, impressions: 2000 }];
  });
  const res = await getGenerativeAiOverview(client, { siteUrl: "x", startDate: "2026-11-01", endDate: "2026-11-30" });
  assert.equal(res.aiShareOfClicks, 0.1);
  assert.equal(res.aiShareOfImpressions, 0.05);
  assert.equal(res.previousPeriod.startDate, "2026-10-02");
  assert.equal(res.previousPeriod.endDate, "2026-10-31");
  assert.equal(res.previousPeriod.clicksChange, 1);
  assert.equal(res.topPages[0].page, "/a");
  assert.deepEqual(res.dailyTrend.map((d) => d.date), ["2026-11-01", "2026-11-02"]);
});
