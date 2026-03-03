import { GscError } from "./errors.js";

export function createRateLimiter({ maxRequests, windowMs, name }) {
  const timestamps = [];

  function pruneExpired(now) {
    const cutoff = now - windowMs;
    while (timestamps.length > 0 && timestamps[0] <= cutoff) {
      timestamps.shift();
    }
  }

  return {
    check() {
      const now = Date.now();
      pruneExpired(now);

      if (timestamps.length >= maxRequests) {
        const oldestTs = timestamps[0];
        const retryAfterMs = oldestTs + windowMs - now;
        const retryAfterSec = Math.ceil(retryAfterMs / 1000);

        throw new GscError(
          `Rate limit exceeded for ${name}: ${maxRequests} requests per ${windowMs / 1000}s window. Retry after ${retryAfterSec}s.`,
          { code: "RATE_LIMITED", statusCode: 429 }
        );
      }

      timestamps.push(now);
    },

    get remaining() {
      pruneExpired(Date.now());
      return maxRequests - timestamps.length;
    },

    reset() {
      timestamps.length = 0;
    },
  };
}
