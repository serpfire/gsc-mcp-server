import Database from "better-sqlite3";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { homedir } from "node:os";
import { runMigrations } from "./schema.js";
import { logger } from "../utils/logger.js";

const DEFAULT_DB_DIR = join(homedir(), ".gsc-mcp");
const DEFAULT_DB_PATH = join(DEFAULT_DB_DIR, "data.db");

export function createDatabase(dbPath) {
  const resolvedPath = dbPath ?? process.env.GSC_DB_PATH ?? DEFAULT_DB_PATH;

  mkdirSync(dirname(resolvedPath), { recursive: true });

  logger.info("Opening SQLite database", { path: resolvedPath });

  const db = new Database(resolvedPath);

  db.pragma("journal_mode = WAL");
  db.pragma("synchronous = NORMAL");
  db.pragma("foreign_keys = ON");

  db.function("REGEXP", { deterministic: true }, (pattern, value) => {
    try {
      return new RegExp(pattern, "i").test(value) ? 1 : 0;
    } catch {
      return 0;
    }
  });

  runMigrations(db);

  logger.info("SQLite database ready");

  return db;
}
