import { normalizeGoogleError } from "../utils/errors.js";

export async function inspectUrl(client, { inspectionUrl, siteUrl, languageCode }) {
  try {
    const { data } = await client.urlInspection.index.inspect({
      requestBody: {
        inspectionUrl,
        siteUrl,
        ...(languageCode && { languageCode }),
      },
    });
    return data.inspectionResult;
  } catch (error) {
    throw normalizeGoogleError(error);
  }
}
