import { normalizeGoogleError } from "../utils/errors.js";

function buildFilterGroups(filters) {
  if (!filters?.length) return undefined;
  return [
    {
      filters: filters.map(({ dimension, operator = "equals", expression }) => ({
        dimension,
        operator,
        expression,
      })),
    },
  ];
}

export async function querySearchAnalytics(client, params) {
  const {
    siteUrl,
    startDate,
    endDate,
    dimensions,
    filters,
    searchType,
    scope,
    aggregationType,
    rowLimit = 1000,
    startRow = 0,
    dataState,
  } = params;

  try {
    const { data } = await client.searchanalytics.query({
      siteUrl,
      requestBody: {
        startDate,
        endDate,
        ...(dimensions && { dimensions }),
        ...(buildFilterGroups(filters) && {
          dimensionFilterGroups: buildFilterGroups(filters),
        }),
        ...(searchType && { type: searchType }),
        ...(scope && { scope }),
        ...(aggregationType && { aggregationType }),
        ...(dataState && { dataState }),
        rowLimit,
        startRow,
      },
    });
    return {
      rows: data.rows ?? [],
      responseAggregationType: data.responseAggregationType,
      ...(data.metadata && { metadata: data.metadata }),
    };
  } catch (error) {
    throw normalizeGoogleError(error);
  }
}
