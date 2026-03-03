import { listSites } from "./gsc/sites.js";
import { logger } from "./utils/logger.js";

export function registerResources(server, clientCtx) {
  server.resource(
    "verified-sites",
    "sites://list",
    {
      description: "All verified sites in Google Search Console — use to discover available sites.",
      mimeType: "application/json",
    },
    async () => {
      try {
        const sites = await listSites(clientCtx.get());
        return {
          contents: [{ uri: "sites://list", mimeType: "application/json", text: JSON.stringify(sites, null, 2) }],
        };
      } catch (error) {
        logger.error("Failed to read sites resource", { message: error.message });
        return {
          contents: [{ uri: "sites://list", mimeType: "application/json", text: JSON.stringify({ error: error.message }) }],
        };
      }
    }
  );
}
