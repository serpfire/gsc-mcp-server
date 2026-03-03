import { assertFreshData } from "./shared.js";
import { listGroups, getGroup } from "./groups/manager.js";
import { compileGroupToSql } from "./groups/compiler.js";

const DEFAULT_GBP_PATTERNS = [
  "utm_source=.*(gmb|gbp|google_my_business|google_business)",
  "utm_medium=.*organic.*local",
  "utm_campaign=.*(gbp|gmb|local)",
];

export async function analyzeTrafficDrop({ db }, params) {
  const {
    siteUrl,
    eventDate,
    brandPatterns,
    gbpPatterns = DEFAULT_GBP_PATTERNS,
  } = params;

  const windows = computeWindows(eventDate);

  assertFreshData(db, siteUrl, windows.oneMonth.before[0], windows.oneMonth.after[1]);

  const resolvedBrand = brandPatterns ?? autoBrandPatterns(siteUrl);

  const views = {
    siteLevel: buildSiteLevelView(db, siteUrl, windows),
    gbpVsOrganic: buildGbpView(db, siteUrl, windows, gbpPatterns),
    queryGroups: buildQueryGroupsView(db, siteUrl, windows),
    urlSegments: buildUrlSegmentsView(db, siteUrl, windows),
    brandVsNonBrand: buildBrandView(db, siteUrl, windows, resolvedBrand),
  };

  const algorithmSignal = detectAlgorithmSignal(views);

  return {
    eventDate,
    windows: {
      twoWeek: { before: windows.twoWeek.before, after: windows.twoWeek.after },
      oneMonth: { before: windows.oneMonth.before, after: windows.oneMonth.after },
    },
    algorithmSignal,
    views,
  };
}

function computeWindows(eventDate) {
  const event = new Date(eventDate);

  const twoWkBeforeStart = addDays(event, -14);
  const twoWkBeforeEnd = addDays(event, -1);
  const twoWkAfterStart = new Date(event);
  const twoWkAfterEnd = addDays(event, 13);

  const moBeforeStart = addDays(event, -30);
  const moBeforeEnd = addDays(event, -1);
  const moAfterStart = new Date(event);
  const moAfterEnd = addDays(event, 29);

  return {
    twoWeek: {
      before: [fmt(twoWkBeforeStart), fmt(twoWkBeforeEnd)],
      after: [fmt(twoWkAfterStart), fmt(twoWkAfterEnd)],
    },
    oneMonth: {
      before: [fmt(moBeforeStart), fmt(moBeforeEnd)],
      after: [fmt(moAfterStart), fmt(moAfterEnd)],
    },
  };
}

function buildSiteLevelView(db, siteUrl, windows) {
  return {
    twoWeek: buildBeforeAfterMetrics(db, siteUrl, windows.twoWeek, "1=1", []),
    oneMonth: buildBeforeAfterMetrics(db, siteUrl, windows.oneMonth, "1=1", []),
  };
}

function buildGbpView(db, siteUrl, windows, gbpPatterns) {
  const gbpWhere = gbpPatterns.map(() => "page REGEXP ?").join(" OR ");
  const gbpClause = gbpPatterns.length > 0 ? `(${gbpWhere})` : "0";
  const organicClause = gbpPatterns.length > 0 ? `NOT (${gbpWhere})` : "1=1";

  const buildWindowView = (window) => ({
    gbp: buildBeforeAfterMetrics(db, siteUrl, window, gbpClause, gbpPatterns),
    organic: buildBeforeAfterMetrics(db, siteUrl, window, organicClause, gbpPatterns),
  });

  return {
    twoWeek: buildWindowView(windows.twoWeek),
    oneMonth: buildWindowView(windows.oneMonth),
  };
}

function buildQueryGroupsView(db, siteUrl, windows) {
  const groups = listGroups(db, { siteUrl, dimension: "query" });

  const buildWindowView = (window) =>
    groups.map((g) => {
      const full = getGroup(db, { siteUrl, groupId: g.id });
      const compiled = compileGroupToSql(full.rules, "query");
      const metrics = buildBeforeAfterMetrics(db, siteUrl, window, compiled.clause, compiled.params);
      return { name: g.name, ...metrics };
    });

  return {
    twoWeek: buildWindowView(windows.twoWeek),
    oneMonth: buildWindowView(windows.oneMonth),
  };
}

function buildUrlSegmentsView(db, siteUrl, windows) {
  const groups = listGroups(db, { siteUrl, dimension: "page" });

  const buildWindowView = (window) =>
    groups.map((g) => {
      const full = getGroup(db, { siteUrl, groupId: g.id });
      const compiled = compileGroupToSql(full.rules, "page");
      const metrics = buildBeforeAfterMetrics(db, siteUrl, window, compiled.clause, compiled.params);
      return { name: g.name, ...metrics };
    });

  return {
    twoWeek: buildWindowView(windows.twoWeek),
    oneMonth: buildWindowView(windows.oneMonth),
  };
}

function buildBrandView(db, siteUrl, windows, brandPatterns) {
  const brandWhere = brandPatterns.map(() => "query REGEXP ?").join(" OR ");
  const brandClause = brandPatterns.length > 0 ? `(${brandWhere})` : "0";
  const nonBrandClause = brandPatterns.length > 0 ? `NOT (${brandWhere})` : "1=1";

  const buildWindowView = (window) => ({
    brand: buildBeforeAfterMetrics(db, siteUrl, window, brandClause, brandPatterns),
    nonBrand: buildBeforeAfterMetrics(db, siteUrl, window, nonBrandClause, brandPatterns),
  });

  return {
    twoWeek: buildWindowView(windows.twoWeek),
    oneMonth: buildWindowView(windows.oneMonth),
  };
}

function buildBeforeAfterMetrics(db, siteUrl, window, filterClause, filterParams) {
  const before = aggregateMetrics(db, siteUrl, window.before[0], window.before[1], filterClause, filterParams);
  const after = aggregateMetrics(db, siteUrl, window.after[0], window.after[1], filterClause, filterParams);

  return {
    before,
    after,
    delta: {
      clicks: after.clicks - before.clicks,
      impressions: after.impressions - before.impressions,
      position: round(after.avgPosition - before.avgPosition, 2),
    },
    pctChange: {
      clicks: pctChange(after.clicks, before.clicks),
      impressions: pctChange(after.impressions, before.impressions),
      position: before.avgPosition ? round((after.avgPosition - before.avgPosition) / before.avgPosition, 4) : null,
    },
  };
}

function aggregateMetrics(db, siteUrl, startDate, endDate, filterClause, filterParams) {
  const sql = `
    SELECT
      COALESCE(SUM(clicks), 0) AS clicks,
      COALESCE(SUM(impressions), 0) AS impressions,
      COALESCE(SUM(position * impressions) / NULLIF(SUM(impressions), 0), 0) AS avg_position
    FROM performance
    WHERE site_url = ? AND date BETWEEN ? AND ? AND ${filterClause}
  `;

  const row = db.prepare(sql).get(siteUrl, startDate, endDate, ...filterParams);

  return {
    clicks: row.clicks,
    impressions: row.impressions,
    avgPosition: round(row.avg_position, 1),
  };
}

function detectAlgorithmSignal(views) {
  const directions = [];

  collectViewDirections(views.siteLevel?.twoWeek, directions);
  collectSegmentDirections(views.gbpVsOrganic?.twoWeek, directions);
  collectArrayDirections(views.queryGroups?.twoWeek, directions);
  collectArrayDirections(views.urlSegments?.twoWeek, directions);
  collectSegmentDirections(views.brandVsNonBrand?.twoWeek, directions);

  if (directions.length === 0) {
    return { isAlgorithmUpdate: false, confidence: 0, signalCount: 0, diagnosis: "Insufficient data to determine." };
  }

  const negCount = directions.filter((d) => d < 0).length;
  const posCount = directions.filter((d) => d > 0).length;
  const dominantDirection = negCount > posCount ? "declining" : "growing";
  const agreement = Math.max(negCount, posCount) / directions.length;

  let diagnosis;
  if (agreement >= 0.8) {
    diagnosis = `Likely algorithm update — ${(agreement * 100).toFixed(0)}% of metrics moved ${dominantDirection} across all views.`;
  } else if (agreement >= 0.6) {
    diagnosis = `Possible algorithm update — ${(agreement * 100).toFixed(0)}% agreement, but some views diverge. Check individual views for targeted issues.`;
  } else {
    diagnosis = `Unlikely algorithm update — metrics moved in mixed directions. Investigate individual views for structural or content-specific causes.`;
  }

  return {
    isAlgorithmUpdate: agreement >= 0.8,
    confidence: round(agreement, 2),
    direction: dominantDirection,
    signalCount: directions.length,
    agreeingSignals: Math.max(negCount, posCount),
    diagnosis,
  };
}

function collectViewDirections(view, directions) {
  if (!view?.delta) return;
  if (view.delta.clicks !== 0) directions.push(Math.sign(view.delta.clicks));
  if (view.delta.impressions !== 0) directions.push(Math.sign(view.delta.impressions));
}

function collectSegmentDirections(segmentView, directions) {
  if (!segmentView) return;
  for (const segment of Object.values(segmentView)) {
    collectViewDirections(segment, directions);
  }
}

function collectArrayDirections(arrayView, directions) {
  if (!arrayView || !Array.isArray(arrayView)) return;
  for (const entry of arrayView) {
    collectViewDirections(entry, directions);
  }
}

function autoBrandPatterns(siteUrl) {
  const domain = siteUrl.replace(/^(sc-domain:|https?:\/\/)/, "").replace(/\/$/, "");
  const name = domain.split(".")[0];
  return [name];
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

function addDays(date, days) {
  const d = new Date(date);
  d.setDate(d.getDate() + days);
  return d;
}

function fmt(date) {
  return date.toISOString().split("T")[0];
}
