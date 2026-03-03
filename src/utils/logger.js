const LEVELS = Object.freeze({
  debug: 0,
  info: 1,
  warn: 2,
  error: 3,
});

const currentLevel = LEVELS[process.env.GSC_LOG_LEVEL] ?? LEVELS.info;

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
  process.stderr.write(formatMessage(level, message, data) + "\n");
}

export const logger = Object.freeze({
  debug: (message, data) => log("debug", message, data),
  info: (message, data) => log("info", message, data),
  warn: (message, data) => log("warn", message, data),
  error: (message, data) => log("error", message, data),
});
