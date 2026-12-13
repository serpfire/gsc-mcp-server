/**
 * A dependency-free Search Console client built on fetch().
 *
 * It mirrors the subset of the `googleapis` searchconsole client that the tool
 * handlers use (same method names, `{ data }` results, gaxios-shaped errors),
 * so the handlers in src/gsc/* work unchanged on Cloudflare Workers, where the
 * `googleapis` package is not available.
 */

const BASE_URL = "https://searchconsole.googleapis.com";

function parseBody(text) {
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    return { raw: text };
  }
}

export function createFetchGscClient(getAccessToken, { fetchImpl = fetch } = {}) {
  async function request(method, path, body) {
    const token = await getAccessToken();
    const res = await fetchImpl(`${BASE_URL}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/json",
        ...(body !== undefined && { "Content-Type": "application/json" }),
      },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    });
    const data = parseBody(await res.text());
    if (!res.ok) {
      const error = new Error(data?.error?.message ?? `Search Console API returned HTTP ${res.status}`);
      error.code = res.status;
      error.response = { status: res.status, data };
      throw error;
    }
    return { data };
  }

  const site = (siteUrl) => `/webmasters/v3/sites/${encodeURIComponent(siteUrl)}`;
  const sitemap = (siteUrl, feedpath) => `${site(siteUrl)}/sitemaps/${encodeURIComponent(feedpath)}`;

  return {
    sites: {
      list: () => request("GET", "/webmasters/v3/sites"),
      get: ({ siteUrl }) => request("GET", site(siteUrl)),
    },
    searchanalytics: {
      query: ({ siteUrl, requestBody }) =>
        request("POST", `${site(siteUrl)}/searchAnalytics/query`, requestBody),
    },
    sitemaps: {
      list: ({ siteUrl }) => request("GET", `${site(siteUrl)}/sitemaps`),
      get: ({ siteUrl, feedpath }) => request("GET", sitemap(siteUrl, feedpath)),
      submit: ({ siteUrl, feedpath }) => request("PUT", sitemap(siteUrl, feedpath)),
      delete: ({ siteUrl, feedpath }) => request("DELETE", sitemap(siteUrl, feedpath)),
    },
    urlInspection: {
      index: {
        inspect: ({ requestBody }) => request("POST", "/v1/urlInspection/index:inspect", requestBody),
      },
    },
  };
}
