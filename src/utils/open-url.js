import { exec } from "node:child_process";
import { platform } from "node:os";
import { logger } from "./logger.js";

/**
 * Open a URL in the user's default browser.
 * Platform-aware: macOS (open), Windows (start), Linux (xdg-open).
 * Best-effort — silently logs on failure since the URL is already
 * printed to stderr for manual copy.
 */
export function openInBrowser(url) {
  const commands = {
    darwin: `open "${url}"`,
    win32: `start "" "${url}"`,
    linux: `xdg-open "${url}"`,
  };

  const cmd = commands[platform()];
  if (!cmd) {
    logger.warn(`Unsupported platform "${platform()}" — open this URL manually:\n${url}`);
    return;
  }

  exec(cmd, (error) => {
    if (error) {
      logger.warn(`Could not open browser automatically — open this URL manually:\n${url}`);
    }
  });
}
