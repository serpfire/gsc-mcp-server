import { GscError } from "../utils/errors.js";
import { getGroup } from "./groups/manager.js";
import { compileGroupToSql } from "./groups/compiler.js";

/**
 * Asserts that synced data exists covering the given date range.
 * Throws a descriptive error if the range is not covered.
 */
export function assertFreshData(db, siteUrl, startDate, endDate) {
  const row = db
    .prepare(
      "SELECT COUNT(*) AS cnt FROM performance WHERE site_url = ? AND date BETWEEN ? AND ?"
    )
    .get(siteUrl, startDate, endDate);

  if (!row || row.cnt === 0) {
    throw new GscError(
      `No cached data for ${siteUrl} between ${startDate} and ${endDate}. ` +
        `Run sync_search_data first with startDate="${startDate}" and endDate="${endDate}".`,
      { code: "DATA_NOT_SYNCED", statusCode: 400 }
    );
  }

  return row.cnt;
}

/**
 * Builds SQL WHERE fragments for optional group filters.
 * Returns { clauses: string[], params: any[] } to be appended to queries.
 */
export function buildGroupFilters(db, siteUrl, { urlSegment, queryGroup } = {}) {
  const clauses = [];
  const params = [];

  if (urlSegment) {
    const group = getGroup(db, { siteUrl, name: urlSegment, dimension: "page" });
    const compiled = compileGroupToSql(group.rules, "page");
    clauses.push(compiled.clause);
    params.push(...compiled.params);
  }

  if (queryGroup) {
    const group = getGroup(db, { siteUrl, name: queryGroup, dimension: "query" });
    const compiled = compileGroupToSql(group.rules, "query");
    clauses.push(compiled.clause);
    params.push(...compiled.params);
  }

  return { clauses, params };
}

/**
 * Injects group filter clauses into a SQL WHERE block.
 * Returns the combined clause string and merged params array.
 */
export function applyGroupFilters(baseClause, baseParams, groupFilters) {
  const allClauses = [baseClause, ...groupFilters.clauses].filter(Boolean);
  const allParams = [...baseParams, ...groupFilters.params];

  return {
    where: allClauses.join(" AND "),
    params: allParams,
  };
}
