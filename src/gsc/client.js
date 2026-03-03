import { google } from "googleapis";
import { logger } from "../utils/logger.js";

export function createGscClient(auth) {
  logger.info("Creating Google Search Console API client");
  return google.searchconsole({ version: "v1", auth });
}
