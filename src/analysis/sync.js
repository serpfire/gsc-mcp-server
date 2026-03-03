import { logger } from "../utils/logger.js";
import { ANALYSIS_DEFAULTS } from "../utils/constants.js";

export async function syncSearchData({ client, db }, params) {
  const {
    siteUrl,
    startDate,
    endDate,
    force = false,
  } = params;

  if (!force) {
    const existing = db
      .prepare(
        "SELECT id, row_count, synced_at FROM sync_runs WHERE site_url = ? AND start_date = ? AND end_date = ?"
      )
      .get(siteUrl, startDate, endDate);

    if (existing) {
      return {
        status: "already_synced",
        syncRun: existing,
        message: `Data for ${startDate} to ${endDate} already synced (${existing.row_count} rows). Use force=true to re-sync.`,
      };
    }
  }

  const startTime = Date.now();
  let totalRows = 0;
  const pageSize = ANALYSIS_DEFAULTS.SYNC_PAGE_SIZE;

  if (force) {
    db.prepare(
      "DELETE FROM performance WHERE site_url = ? AND date BETWEEN ? AND ?"
    ).run(siteUrl, startDate, endDate);

    db.prepare(
      "DELETE FROM sync_runs WHERE site_url = ? AND start_date = ? AND end_date = ?"
    ).run(siteUrl, startDate, endDate);
  }

  const insertStmt = db.prepare(`
    INSERT OR REPLACE INTO performance (site_url, query, page, date, clicks, impressions, ctr, position)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const insertBatch = db.transaction((rows) => {
    for (const row of rows) {
      insertStmt.run(
        siteUrl,
        row.keys[0],
        row.keys[1],
        row.keys[2],
        row.clicks ?? 0,
        row.impressions ?? 0,
        row.ctr ?? 0,
        row.position ?? 0
      );
    }
  });

  let startRow = 0;
  let hasMore = true;

  while (hasMore) {
    logger.debug("Fetching page", { startRow, pageSize });

    const { data } = await client.searchanalytics.query({
      siteUrl,
      requestBody: {
        startDate,
        endDate,
        dimensions: ["query", "page", "date"],
        rowLimit: pageSize,
        startRow,
        dataState: "all",
      },
    });

    const rows = data.rows ?? [];

    if (rows.length > 0) {
      insertBatch(rows);
      totalRows += rows.length;
    }

    hasMore = rows.length === pageSize;
    startRow += pageSize;

    logger.debug("Synced page", { fetched: rows.length, totalRows });
  }

  const durationMs = Date.now() - startTime;

  db.prepare(`
    INSERT OR REPLACE INTO sync_runs (site_url, start_date, end_date, row_count, duration_ms)
    VALUES (?, ?, ?, ?, ?)
  `).run(siteUrl, startDate, endDate, totalRows, durationMs);

  return {
    status: "synced",
    siteUrl,
    startDate,
    endDate,
    rowCount: totalRows,
    durationMs,
    message: `Synced ${totalRows} rows in ${(durationMs / 1000).toFixed(1)}s`,
  };
}
