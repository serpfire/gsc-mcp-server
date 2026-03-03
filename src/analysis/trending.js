import { assertFreshData, buildGroupFilters, applyGroupFilters } from "./shared.js";
import { ANALYSIS_DEFAULTS } from "../utils/constants.js";

export async function findTrendingQueries(ctx, params) {
  return findTrending(ctx, { ...params, dimension: "query" });
}

export async function findTrendingPages(ctx, params) {
  return findTrending(ctx, { ...params, dimension: "page" });
}

async function findTrending({ db }, params) {
  const {
    siteUrl,
    endDate,
    periodDays = "28",
    comparisonMode = "pop",
    direction = "both",
    metric = "clicks",
    minImpressions = ANALYSIS_DEFAULTS.TRENDING_MIN_IMPRESSIONS,
    limit = ANALYSIS_DEFAULTS.TRENDING_LIMIT,
    urlSegment,
    queryGroup,
    dimension,
  } = params;

  const days = parseInt(periodDays, 10);
  const { currentPeriod, previousPeriod } = computePeriods(endDate, days, comparisonMode);

  assertFreshData(db, siteUrl, currentPeriod.start, currentPeriod.end);

  if (comparisonMode === "yoy") {
    assertFreshData(db, siteUrl, previousPeriod.start, previousPeriod.end);
  }

  const groupFilters = buildGroupFilters(db, siteUrl, { urlSegment, queryGroup });
  const { where: filterWhere, params: filterParams } = applyGroupFilters(
    "1=1",
    [],
    groupFilters
  );

  const col = dimension;

  const directionFilter = buildDirectionFilter(direction, metric);

  const sql = `
    WITH current_period AS (
      SELECT
        ${col},
        SUM(clicks) AS clicks,
        SUM(impressions) AS impressions,
        SUM(clicks) * 1.0 / NULLIF(SUM(impressions), 0) AS ctr,
        SUM(position * impressions) / NULLIF(SUM(impressions), 0) AS avg_position
      FROM performance
      WHERE site_url = ? AND date BETWEEN ? AND ? AND ${filterWhere}
      GROUP BY ${col}
      HAVING SUM(impressions) >= ?
    ),
    previous_period AS (
      SELECT
        ${col},
        SUM(clicks) AS clicks,
        SUM(impressions) AS impressions,
        SUM(clicks) * 1.0 / NULLIF(SUM(impressions), 0) AS ctr,
        SUM(position * impressions) / NULLIF(SUM(impressions), 0) AS avg_position
      FROM performance
      WHERE site_url = ? AND date BETWEEN ? AND ? AND ${filterWhere}
      GROUP BY ${col}
    )
    SELECT
      COALESCE(c.${col}, p.${col}) AS item,
      c.clicks AS cur_clicks,
      c.impressions AS cur_impressions,
      c.ctr AS cur_ctr,
      c.avg_position AS cur_position,
      p.clicks AS prev_clicks,
      p.impressions AS prev_impressions,
      p.ctr AS prev_ctr,
      p.avg_position AS prev_position,
      COALESCE(c.clicks, 0) - COALESCE(p.clicks, 0) AS delta_clicks,
      COALESCE(c.impressions, 0) - COALESCE(p.impressions, 0) AS delta_impressions,
      COALESCE(c.avg_position, 0) - COALESCE(p.avg_position, 0) AS delta_position,
      ABS(COALESCE(c.clicks, 0) - COALESCE(p.clicks, 0))
        + ABS(COALESCE(c.impressions, 0) - COALESCE(p.impressions, 0)) * 0.01 AS impact_score,
      CASE
        WHEN c.${col} IS NOT NULL AND p.${col} IS NULL THEN 1
        ELSE 0
      END AS is_new,
      CASE
        WHEN c.${col} IS NULL AND p.${col} IS NOT NULL THEN 1
        ELSE 0
      END AS is_lost
    FROM current_period c
    LEFT JOIN previous_period p ON c.${col} = p.${col}

    UNION ALL

    SELECT
      p.${col} AS item,
      NULL AS cur_clicks,
      NULL AS cur_impressions,
      NULL AS cur_ctr,
      NULL AS cur_position,
      p.clicks AS prev_clicks,
      p.impressions AS prev_impressions,
      p.ctr AS prev_ctr,
      p.avg_position AS prev_position,
      0 - COALESCE(p.clicks, 0) AS delta_clicks,
      0 - COALESCE(p.impressions, 0) AS delta_impressions,
      0 - COALESCE(p.avg_position, 0) AS delta_position,
      ABS(COALESCE(p.clicks, 0)) + ABS(COALESCE(p.impressions, 0)) * 0.01 AS impact_score,
      0 AS is_new,
      1 AS is_lost
    FROM previous_period p
    LEFT JOIN current_period c ON p.${col} = c.${col}
    WHERE c.${col} IS NULL

    ORDER BY impact_score DESC
    LIMIT ?
  `;

  const queryParams = [
    siteUrl,
    currentPeriod.start,
    currentPeriod.end,
    ...filterParams,
    minImpressions,
    siteUrl,
    previousPeriod.start,
    previousPeriod.end,
    ...filterParams,
    limit,
  ];

  const rows = db.prepare(sql).all(...queryParams);

  const filtered = rows.filter((r) => matchesDirection(r, direction, metric));

  const results = filtered.map((r) => ({
    [dimension]: r.item,
    current: {
      clicks: r.cur_clicks ?? 0,
      impressions: r.cur_impressions ?? 0,
      ctr: round(r.cur_ctr, 4),
      avgPosition: round(r.cur_position, 1),
    },
    previous: {
      clicks: r.prev_clicks ?? 0,
      impressions: r.prev_impressions ?? 0,
      ctr: round(r.prev_ctr, 4),
      avgPosition: round(r.prev_position, 1),
    },
    delta: {
      clicks: r.delta_clicks,
      impressions: r.delta_impressions,
      position: round(r.delta_position, 1),
    },
    pctChange: {
      clicks: pctChange(r.cur_clicks, r.prev_clicks),
      impressions: pctChange(r.cur_impressions, r.prev_impressions),
      position: r.prev_position ? round(r.delta_position / r.prev_position, 4) : null,
    },
    impactScore: round(r.impact_score, 1),
    direction: r.delta_clicks > 0 ? "growing" : r.delta_clicks < 0 ? "declining" : "flat",
    isNew: r.is_new === 1,
    isLost: r.is_lost === 1,
  }));

  return {
    results,
    metadata: {
      currentPeriod,
      previousPeriod,
      comparisonMode,
      periodDays: days,
      direction,
      metric,
      dimension,
    },
  };
}

function computePeriods(endDate, days, mode) {
  const end = new Date(endDate);

  const currentStart = new Date(end);
  currentStart.setDate(currentStart.getDate() - days + 1);

  let prevStart, prevEnd;

  if (mode === "yoy") {
    prevEnd = new Date(end);
    prevEnd.setFullYear(prevEnd.getFullYear() - 1);
    prevStart = new Date(prevEnd);
    prevStart.setDate(prevStart.getDate() - days + 1);
  } else {
    prevEnd = new Date(currentStart);
    prevEnd.setDate(prevEnd.getDate() - 1);
    prevStart = new Date(prevEnd);
    prevStart.setDate(prevStart.getDate() - days + 1);
  }

  return {
    currentPeriod: { start: fmt(currentStart), end: fmt(end) },
    previousPeriod: { start: fmt(prevStart), end: fmt(prevEnd) },
  };
}

function matchesDirection(row, direction, metric) {
  if (direction === "both") return true;
  const delta = metric === "position" ? row.delta_position : row[`delta_${metric}`];
  if (direction === "growing") {
    return metric === "position" ? delta < 0 : delta > 0;
  }
  return metric === "position" ? delta > 0 : delta < 0;
}

function buildDirectionFilter(direction, metric) {
  if (direction === "both") return "";
  return "";
}

function pctChange(current, previous) {
  if (!previous || previous === 0) return current ? 1 : 0;
  return round((current - previous) / previous, 4);
}

function round(val, decimals) {
  if (val == null) return 0;
  const factor = 10 ** decimals;
  return Math.round(val * factor) / factor;
}

function fmt(date) {
  return date.toISOString().split("T")[0];
}
