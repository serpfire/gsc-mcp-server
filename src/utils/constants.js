export const GSC_SCOPES = Object.freeze({
  READONLY: "https://www.googleapis.com/auth/webmasters.readonly",
  READWRITE: "https://www.googleapis.com/auth/webmasters",
});

export const RATE_LIMITS = Object.freeze({
  SEARCH_ANALYTICS_QPM: 1200,
  URL_INSPECTION_QPD: 2000,
  SITEMAPS_QPM: 60,
  SITES_QPM: 60,
});

export const DEFAULTS = Object.freeze({
  AUTH_MODE: "oauth",
  LOG_LEVEL: "info",
  SEARCH_ANALYTICS_ROW_LIMIT: 1000,
  SEARCH_ANALYTICS_MAX_ROW_LIMIT: 25000,
  SEARCH_ANALYTICS_START_ROW: 0,
});

export const DIMENSIONS = Object.freeze([
  "date",
  "query",
  "page",
  "country",
  "device",
  "searchAppearance",
]);

export const SEARCH_TYPES = Object.freeze([
  "web",
  "image",
  "video",
  "news",
  "discover",
  "googleNews",
]);

export const DATA_STATES = Object.freeze(["all", "final"]);

export const FILTER_OPERATORS = Object.freeze([
  "contains",
  "equals",
  "notContains",
  "notEquals",
  "includingRegex",
  "excludingRegex",
]);

export const FILTER_DIMENSIONS = Object.freeze([
  "country",
  "device",
  "page",
  "query",
  "searchAppearance",
]);

export const AGGREGATION_TYPES = Object.freeze(["auto", "byPage", "byProperty"]);

export const ANALYSIS_DEFAULTS = Object.freeze({
  SYNC_PAGE_SIZE: 25000,
  LHF_MIN_POSITION: 2,
  LHF_MAX_POSITION: 20,
  LHF_MIN_IMPRESSIONS: 100,
  LHF_LIMIT: 50,
  CANNIB_MIN_URLS: 2,
  CANNIB_MIN_IMPRESSIONS: 50,
  CANNIB_LIMIT: 50,
  TRENDING_MIN_IMPRESSIONS: 50,
  TRENDING_LIMIT: 50,
  SEMANTIC_THRESHOLD: 0.3,
  SEMANTIC_MAX_QUERIES_PER_PAGE: 200,
  AUTO_SEGMENT_MIN_PAGES: 5,
  AUTO_SEGMENT_MIN_SHARE_PCT: 0.02,
  AUTO_SEGMENT_MAX_SEGMENTS: 15,
  AUTO_GROUP_MIN_QUERIES: 10,
  AUTO_GROUP_MIN_IMPRESSIONS: 100,
  AUTO_GROUP_MAX_GROUPS: 15,
  AUTO_GROUP_NGRAM_OVERLAP_THRESHOLD: 0.6,
});
