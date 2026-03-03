import { assertFreshData, buildGroupFilters, applyGroupFilters } from "./shared.js";
import { ANALYSIS_DEFAULTS } from "../utils/constants.js";

export async function detectCannibalization({ db }, params) {
  const {
    siteUrl,
    minUrls = ANALYSIS_DEFAULTS.CANNIB_MIN_URLS,
    minImpressions = ANALYSIS_DEFAULTS.CANNIB_MIN_IMPRESSIONS,
    limit = ANALYSIS_DEFAULTS.CANNIB_LIMIT,
    urlSegment,
    queryGroup,
  } = params;

  assertFreshData(db, siteUrl, "1900-01-01", "2999-12-31");

  const groupFilters = buildGroupFilters(db, siteUrl, { urlSegment, queryGroup });
  const { where: filterWhere, params: filterParams } = applyGroupFilters(
    "1=1",
    [],
    groupFilters
  );

  const sql = `
    WITH query_pages AS (
      SELECT
        query,
        page,
        SUM(clicks) AS clicks,
        SUM(impressions) AS impressions,
        SUM(position * impressions) / NULLIF(SUM(impressions), 0) AS avg_position
      FROM performance
      WHERE site_url = ? AND ${filterWhere}
      GROUP BY query, page
    ),
    query_stats AS (
      SELECT
        query,
        COUNT(DISTINCT page) AS url_count,
        SUM(clicks) AS total_clicks,
        SUM(impressions) AS total_impressions
      FROM query_pages
      GROUP BY query
      HAVING COUNT(DISTINCT page) >= ? AND SUM(impressions) >= ?
    )
    SELECT
      qp.query,
      qp.page,
      qp.clicks,
      qp.impressions,
      qp.avg_position,
      qs.url_count,
      qs.total_clicks,
      qs.total_impressions
    FROM query_pages qp
    JOIN query_stats qs ON qp.query = qs.query
    ORDER BY qs.total_impressions DESC, qp.query, qp.clicks DESC
  `;

  const rows = db.prepare(sql).all(siteUrl, ...filterParams, minUrls, minImpressions);

  const queryMap = new Map();
  for (const row of rows) {
    if (!queryMap.has(row.query)) {
      queryMap.set(row.query, {
        query: row.query,
        urlCount: row.url_count,
        totalClicks: row.total_clicks,
        totalImpressions: row.total_impressions,
        pages: [],
      });
    }
    queryMap.get(row.query).pages.push({
      page: row.page,
      clicks: row.clicks,
      impressions: row.impressions,
      position: round(row.avg_position, 1),
      clickShare: row.total_clicks > 0 ? round(row.clicks / row.total_clicks, 4) : 0,
    });
  }

  const results = [];
  for (const entry of queryMap.values()) {
    const clickShares = entry.pages.map((p) => p.clickShare);
    const hhi = clickShares.reduce((sum, s) => sum + s * s, 0);
    const severity = round(1 - hhi, 4);
    const leader = entry.pages[0];
    const recommendation = deriveRecommendation(leader.clickShare, leader.position, severity);

    results.push({
      ...entry,
      hhi: round(hhi, 4),
      severity,
      recommendation,
    });
  }

  results.sort((a, b) => b.severity - a.severity || b.totalImpressions - a.totalImpressions);

  return {
    results: results.slice(0, limit),
    metadata: {
      siteUrl,
      filters: { minUrls, minImpressions, urlSegment, queryGroup },
      totalCannibalized: results.length,
    },
  };
}

function deriveRecommendation(leaderShare, leaderPosition, severity) {
  if (leaderShare > 0.7 && leaderPosition < 5) {
    return "REDIRECT_OTHERS";
  }
  if (leaderShare > 0.5) {
    return "CONSOLIDATE";
  }
  if (severity > 0.5) {
    return "DIFFERENTIATE";
  }
  return "CONSOLIDATE";
}

function round(val, decimals) {
  if (val == null) return 0;
  const factor = 10 ** decimals;
  return Math.round(val * factor) / factor;
}
