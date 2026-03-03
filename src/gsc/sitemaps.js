import { normalizeGoogleError } from "../utils/errors.js";

export async function listSitemaps(client, { siteUrl }) {
  try {
    const { data } = await client.sitemaps.list({ siteUrl });
    return data.sitemap ?? [];
  } catch (error) {
    throw normalizeGoogleError(error);
  }
}

export async function getSitemap(client, { siteUrl, feedpath }) {
  try {
    const { data } = await client.sitemaps.get({ siteUrl, feedpath });
    return data;
  } catch (error) {
    throw normalizeGoogleError(error);
  }
}

export async function submitSitemap(client, { siteUrl, feedpath }) {
  try {
    await client.sitemaps.submit({ siteUrl, feedpath });
    return { success: true, message: `Sitemap submitted: ${feedpath}` };
  } catch (error) {
    throw normalizeGoogleError(error);
  }
}

export async function deleteSitemap(client, { siteUrl, feedpath }) {
  try {
    await client.sitemaps.delete({ siteUrl, feedpath });
    return { success: true, message: `Sitemap deleted: ${feedpath}` };
  } catch (error) {
    throw normalizeGoogleError(error);
  }
}
