import { logger } from "../utils/logger.js";

const MIGRATIONS = [
  {
    version: 1,
    description: "Initial schema — performance matrix, groups, semantic tables",
    up(db) {
      db.exec(`
        CREATE TABLE sync_runs (
          id          INTEGER PRIMARY KEY AUTOINCREMENT,
          site_url    TEXT NOT NULL,
          start_date  TEXT NOT NULL,
          end_date    TEXT NOT NULL,
          row_count   INTEGER NOT NULL,
          synced_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
          duration_ms INTEGER,
          UNIQUE(site_url, start_date, end_date)
        );

        CREATE TABLE performance (
          id          INTEGER PRIMARY KEY AUTOINCREMENT,
          site_url    TEXT NOT NULL,
          query       TEXT NOT NULL,
          page        TEXT NOT NULL,
          date        TEXT NOT NULL,
          clicks      REAL NOT NULL DEFAULT 0,
          impressions REAL NOT NULL DEFAULT 0,
          ctr         REAL NOT NULL DEFAULT 0,
          position    REAL NOT NULL DEFAULT 0,
          UNIQUE(site_url, query, page, date)
        );

        CREATE INDEX idx_perf_position  ON performance(site_url, position, impressions);
        CREATE INDEX idx_perf_query     ON performance(site_url, query, page);
        CREATE INDEX idx_perf_page      ON performance(site_url, page);
        CREATE INDEX idx_perf_date      ON performance(site_url, date);
        CREATE INDEX idx_perf_composite ON performance(site_url, date, query, page);

        CREATE TABLE groups (
          id          INTEGER PRIMARY KEY AUTOINCREMENT,
          site_url    TEXT NOT NULL,
          name        TEXT NOT NULL,
          dimension   TEXT NOT NULL CHECK(dimension IN ('page', 'query')),
          description TEXT,
          created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
          updated_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
          UNIQUE(site_url, name, dimension)
        );

        CREATE TABLE group_rules (
          id         INTEGER PRIMARY KEY AUTOINCREMENT,
          group_id   INTEGER NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
          combinator TEXT NOT NULL DEFAULT 'OR' CHECK(combinator IN ('OR', 'AND', 'NOT')),
          pattern    TEXT NOT NULL,
          sort_order INTEGER NOT NULL DEFAULT 0,
          UNIQUE(group_id, sort_order)
        );

        CREATE TABLE query_similarity (
          id          INTEGER PRIMARY KEY AUTOINCREMENT,
          site_url    TEXT NOT NULL,
          query_a     TEXT NOT NULL,
          query_b     TEXT NOT NULL,
          similarity  REAL NOT NULL,
          method      TEXT NOT NULL,
          computed_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
          CHECK(query_a < query_b),
          UNIQUE(site_url, query_a, query_b, method)
        );

        CREATE TABLE semantic_clusters (
          id            INTEGER PRIMARY KEY AUTOINCREMENT,
          site_url      TEXT NOT NULL,
          cluster_id    INTEGER NOT NULL,
          cluster_label TEXT NOT NULL,
          query         TEXT NOT NULL,
          score         REAL NOT NULL,
          computed_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
          UNIQUE(site_url, cluster_id, query)
        );

        CREATE TABLE schema_version (version INTEGER NOT NULL);
        INSERT INTO schema_version (version) VALUES (1);
      `);
    },
  },
];

export function runMigrations(db) {
  const hasVersionTable = db
    .prepare(
      "SELECT name FROM sqlite_master WHERE type='table' AND name='schema_version'"
    )
    .get();

  let currentVersion = 0;
  if (hasVersionTable) {
    const row = db.prepare("SELECT MAX(version) AS v FROM schema_version").get();
    currentVersion = row?.v ?? 0;
  }

  const pending = MIGRATIONS.filter((m) => m.version > currentVersion);

  if (pending.length === 0) {
    logger.debug("Database schema up to date", { version: currentVersion });
    return;
  }

  for (const migration of pending) {
    logger.info("Running migration", {
      version: migration.version,
      description: migration.description,
    });

    const runMigration = db.transaction(() => {
      migration.up(db);
    });

    runMigration();
  }

  logger.info("Migrations complete", {
    from: currentVersion,
    to: pending[pending.length - 1].version,
  });
}
