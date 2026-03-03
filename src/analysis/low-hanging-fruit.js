import { assertFreshData, buildGroupFilters, applyGroupFilters } from "./shared.js";
import { ANALYSIS_DEFAULTS } from "../utils/constants.js";

export async function findLowHangingFruit({ db }, params) {
  const {
    siteUrl,
    minPosition = ANALYSIS_DEFAULTS.LHF_MIN_POSITION,
    maxPosition = ANALYSIS_DEFAULTS.LHF_MAX_POSITION,
    minImpressions = ANALYSIS_DEFAULTS.LHF_MIN_IMPRESSIONS,
    limit = ANALYSIS_DEFAULTS.LHF_LIMIT,
    urlSegment,
    queryGroup,
  } = params;

  assertFreshData(db, siteUrl, "1900-01-01", "2999-12-31");

  const groupFilters = buildGroupFilters(db, siteUrl, { urlSegment, queryGroup });

  const { where: groupWhere, params: groupParams } = applyGroupFilters(
    "site_url = ?",
    [siteUrl],
    groupFilters
  );

  const sql = `
    WITH aggregated AS (
      SELECT
        query,
        page,
        SUM(clicks) AS total_clicks,
        SUM(impressions) AS total_impressions,
        SUM(clicks) * 1.0 / NULLIF(SUM(impressions), 0) AS ctr,
        SUM(position * impressions) / NULLIF(SUM(impressions), 0) AS avg_position
      FROM performance
      WHERE ${groupWhere}
      GROUP BY query, page
    )
    SELECT
      query,
      page,
      total_clicks AS clicks,
      total_impressions AS impressions,
      ctr,
      avg_position AS position,
      total_impressions * (21 - avg_position) * (1 - ctr) AS opportunity_score
    FROM aggregated
    WHERE avg_position BETWEEN ? AND ? AND total_impressions >= ?
    ORDER BY opportunity_score DESC
    LIMIT ?
  `;

  const results = db
    .prepare(sql)
    .all(...groupParams, minPosition, maxPosition, minImpressions, limit);

  return {
    results: results.map((r) => ({
      query: r.query,
      page: r.page,
      clicks: r.clicks,
      impressions: r.impressions,
      ctr: round(r.ctr, 4),
      position: round(r.position, 1),
      opportunityScore: round(r.opportunity_score, 0),
    })),
    metadata: {
      siteUrl,
      filters: { minPosition, maxPosition, minImpressions, urlSegment, queryGroup },
      resultCount: results.length,
    },
  };
}

function round(val, decimals) {
  if (val == null) return 0;
  const factor = 10 ** decimals;
  return Math.round(val * factor) / factor;
}
