const LEVELS = Object.freeze({
  debug: 0,
  info: 1,
  warn: 2,
  error: 3,
});

const env = typeof process !== "undefined" ? process.env ?? {} : {};
const currentLevel = LEVELS[env.GSC_LOG_LEVEL] ?? LEVELS.info;

function formatMessage(level, message, data) {
  const entry = {
    timestamp: new Date().toISOString(),
    level,
    message,
    ...(data !== undefined && { data }),
  };
  return JSON.stringify(entry);
}

function log(level, message, data) {
  if (LEVELS[level] < currentLevel) return;
  const line = formatMessage(level, message, data);
  // stdout carries the MCP protocol in stdio mode, so logs go to stderr.
  // Cloudflare Workers have no process.stderr; console.error goes to Workers Logs.
  if (typeof process !== "undefined" && process.stderr?.write) {
    process.stderr.write(line + "\n");
  } else {
    console.error(line);
  }
}

export const logger = Object.freeze({
  debug: (message, data) => log("debug", message, data),
  info: (message, data) => log("info", message, data),
  warn: (message, data) => log("warn", message, data),
  error: (message, data) => log("error", message, data),
});
