import { normalizeGoogleError } from "../utils/errors.js";

const PERMISSION_LABELS = {
  siteOwner: "Owner",
  siteFullUser: "Full",
  siteRestrictedUser: "Restricted",
  siteUnverifiedUser: "Unverified",
};

function formatSiteList(sites) {
  const grouped = {};
  for (const site of sites) {
    const level = PERMISSION_LABELS[site.permissionLevel] ?? site.permissionLevel;
    if (!grouped[level]) grouped[level] = [];
    grouped[level].push(site.siteUrl);
  }

  const lines = [`Found ${sites.length} sites:\n`];
  for (const [level, urls] of Object.entries(grouped)) {
    lines.push(`## ${level} (${urls.length})`);
    for (const url of urls.sort()) {
      lines.push(`  - ${url}`);
    }
    lines.push("");
  }

  return lines.join("\n");
}

export async function listSites(client) {
  try {
    const { data } = await client.sites.list();
    const sites = data.siteEntry ?? [];

    if (sites.length === 0) {
      return {
        summary: "No sites found.",
        hint:
          "This usually means the authenticated Google account " +
          "does not have access to any Search Console properties. " +
          "Try running the switch_account tool to sign in with a different account.",
        sites: [],
      };
    }

    return {
      summary: formatSiteList(sites),
      sites,
    };
  } catch (error) {
    throw normalizeGoogleError(error);
  }
}

export async function getSite(client, { siteUrl }) {
  try {
    const { data } = await client.sites.get({ siteUrl });
    return data;
  } catch (error) {
    throw normalizeGoogleError(error);
  }
}
