import { assertFreshData } from "./shared.js";
import { listGroups, getGroup } from "./groups/manager.js";
import { compileGroupToSql } from "./groups/compiler.js";

export async function getGroupPerformance({ db }, params) {
  const {
    siteUrl,
    dimension,
    startDate,
    endDate,
  } = params;

  assertFreshData(db, siteUrl, startDate, endDate);

  const groups = listGroups(db, { siteUrl, dimension });

  const results = [];

  for (const g of groups) {
    const full = getGroup(db, { siteUrl, groupId: g.id });
    const column = dimension === "page" ? "page" : "query";
    const compiled = compileGroupToSql(full.rules, column);

    const sql = `
      SELECT
        SUM(clicks) AS clicks,
        SUM(impressions) AS impressions,
        SUM(clicks) * 1.0 / NULLIF(SUM(impressions), 0) AS ctr,
        SUM(position * impressions) / NULLIF(SUM(impressions), 0) AS avg_position,
        COUNT(DISTINCT ${column}) AS unique_items,
        COUNT(DISTINCT date) AS days
      FROM performance
      WHERE site_url = ? AND date BETWEEN ? AND ? AND ${compiled.clause}
    `;

    const row = db.prepare(sql).get(siteUrl, startDate, endDate, ...compiled.params);

    results.push({
      name: g.name,
      dimension: g.dimension,
      clicks: row.clicks ?? 0,
      impressions: row.impressions ?? 0,
      ctr: round(row.ctr, 4),
      avgPosition: round(row.avg_position, 1),
      uniqueItems: row.unique_items ?? 0,
      days: row.days ?? 0,
    });
  }

  const totalSql = `
    SELECT
      SUM(clicks) AS clicks,
      SUM(impressions) AS impressions,
      SUM(clicks) * 1.0 / NULLIF(SUM(impressions), 0) AS ctr,
      SUM(position * impressions) / NULLIF(SUM(impressions), 0) AS avg_position
    FROM performance
    WHERE site_url = ? AND date BETWEEN ? AND ?
  `;

  const total = db.prepare(totalSql).get(siteUrl, startDate, endDate);

  for (const r of results) {
    r.clickShare = total.clicks > 0 ? round(r.clicks / total.clicks, 4) : 0;
    r.impressionShare = total.impressions > 0 ? round(r.impressions / total.impressions, 4) : 0;
  }

  return {
    groups: results.sort((a, b) => b.clicks - a.clicks),
    total: {
      clicks: total.clicks ?? 0,
      impressions: total.impressions ?? 0,
      ctr: round(total.ctr, 4),
      avgPosition: round(total.avg_position, 1),
    },
    metadata: {
      siteUrl,
      dimension,
      startDate,
      endDate,
      groupCount: results.length,
    },
  };
}

function round(val, decimals) {
  if (val == null) return 0;
  const factor = 10 ** decimals;
  return Math.round(val * factor) / factor;
}
