import { assertFreshData } from "./shared.js";
import { createGroup, listGroups } from "./groups/manager.js";
import { ANALYSIS_DEFAULTS } from "../utils/constants.js";

const OVERLAP_THRESHOLD = 0.6;

const STOPWORDS = new Set([
  "a", "an", "the", "and", "or", "but", "in", "on", "at", "to", "for",
  "of", "with", "by", "is", "it", "that", "this", "are", "was", "be",
  "from", "as", "do", "does", "did", "can", "will", "my", "your", "i",
]);

const INTENT_PATTERNS = Object.freeze({
  "local-intent": [/\bnear me\b/i, /\bnear \w+/i, /\bin \w+/i],
  "informational": [/\bhow to\b/i, /\bwhat is\b/i, /\bwhat are\b/i, /\bwhy\b/i, /\bguide\b/i, /\btutorial\b/i],
  "commercial": [/\bcost\b/i, /\bprice\b/i, /\bfee\b/i, /\bhow much\b/i, /\bworth\b/i, /\baverage\b/i],
  "comparison": [/\bbest\b/i, /\btop \d+/i, /\breview/i, /\bvs\b/i, /\bversus\b/i, /\bcompared\b/i],
});

/**
 * Analyze all distinct queries in cached data and create query groups
 * based on detected themes, intent modifiers, and n-gram frequency.
 */
export async function autoGroupQueries({ db }, params) {
  const {
    siteUrl,
    minQueries = ANALYSIS_DEFAULTS.AUTO_GROUP_MIN_QUERIES,
    minImpressions = ANALYSIS_DEFAULTS.AUTO_GROUP_MIN_IMPRESSIONS,
    maxGroups = ANALYSIS_DEFAULTS.AUTO_GROUP_MAX_GROUPS,
    dryRun = false,
    brandOverride,
  } = params;

  assertFreshData(db, siteUrl, "1900-01-01", "2999-12-31");

  const rows = db
    .prepare(
      "SELECT query, SUM(impressions) AS impressions FROM performance WHERE site_url = ? GROUP BY query"
    )
    .all(siteUrl);

  const queries = rows.map((r) => ({ query: r.query, impressions: r.impressions }));
  const totalQueries = queries.length;

  if (totalQueries === 0) {
    return { groups: [], metadata: buildMeta(siteUrl, 0, 0, 0, dryRun) };
  }

  const existingGroups = listGroups(db, { siteUrl, dimension: "query" });
  const existingNames = new Set(existingGroups.map((g) => g.name));

  const candidates = [];

  const brandCandidate = detectBrandGroup(siteUrl, queries, brandOverride, minQueries);
  if (brandCandidate) candidates.push(brandCandidate);

  const ngramCandidates = detectNgramGroups(queries, minQueries, minImpressions);
  candidates.push(...ngramCandidates);

  const intentCandidates = detectIntentGroups(queries, minQueries);
  candidates.push(...intentCandidates);

  const deduped = deduplicateCandidates(candidates);
  const deoverlapped = deoverlapByQuerySet(deduped, queries);
  const sorted = deoverlapped.sort((a, b) => b.totalImpressions - a.totalImpressions);
  const capped = sorted.slice(0, maxGroups);

  let created = 0;
  let skipped = 0;

  const groups = capped.map((candidate) => {
    if (existingNames.has(candidate.name)) {
      skipped++;
      return { ...candidate, status: "skipped" };
    }

    if (dryRun) {
      return { ...candidate, status: "preview" };
    }

    createGroup(db, {
      siteUrl,
      name: candidate.name,
      dimension: "query",
      description: `Auto-detected ${candidate.type}: ${candidate.queryCount} queries, ${candidate.totalImpressions} impressions`,
      rules: [{ combinator: "OR", pattern: candidate.pattern }],
    });

    created++;
    return { ...candidate, status: "created" };
  });

  return {
    groups,
    metadata: buildMeta(siteUrl, totalQueries, created, skipped, dryRun),
  };
}

/**
 * Detect brand queries from the site domain name.
 */
function detectBrandGroup(siteUrl, queries, brandOverride, minQueries) {
  const brandName = brandOverride ?? extractBrandName(siteUrl);
  if (!brandName) return null;

  const pattern = escapeRegex(brandName);
  const regex = new RegExp(pattern, "i");
  const matched = queries.filter((q) => regex.test(q.query));

  if (matched.length < minQueries) return null;

  return {
    name: "brand-queries",
    type: "brand",
    pattern,
    queryCount: matched.length,
    totalImpressions: sumImpressions(matched),
    sampleQueries: matched.slice(0, 5).map((q) => q.query),
  };
}

function extractBrandName(siteUrl) {
  const domain = siteUrl.replace(/^(sc-domain:|https?:\/\/)/, "").replace(/\/$/, "");
  const name = domain.split(".")[0];
  if (!name || name.length < 3) return null;
  return name;
}

/**
 * Detect high-frequency n-gram groups from query text.
 * Extracts 2-word and 3-word phrases, ranked by total impressions.
 */
function detectNgramGroups(queries, minQueries, minImpressions) {
  const bigrams = extractNgrams(queries, 2);
  const trigrams = extractNgrams(queries, 3);

  const all = new Map([...bigrams, ...trigrams]);

  const qualified = [];
  for (const [ngram, data] of all) {
    if (data.count < minQueries) continue;
    if (data.totalImpressions < minImpressions) continue;
    qualified.push({ ngram, ...data });
  }

  return qualified.map((entry) => ({
    name: toGroupName(entry.ngram),
    type: "ngram",
    pattern: buildNgramPattern(entry.ngram),
    queryCount: entry.count,
    totalImpressions: entry.totalImpressions,
    sampleQueries: entry.samples.slice(0, 5),
  }));
}

/**
 * Extract n-grams of the specified size from all queries.
 */
function extractNgrams(queries, n) {
  const ngramMap = new Map();

  for (const { query, impressions } of queries) {
    const words = query.toLowerCase().split(/\s+/).filter((w) => w.length > 0);
    if (words.length < n) continue;

    for (let i = 0; i <= words.length - n; i++) {
      const ngram = words.slice(i, i + n).join(" ");
      if (isAllStopwords(ngram)) continue;

      const entry = ngramMap.get(ngram) ?? { count: 0, totalImpressions: 0, samples: [] };
      entry.count++;
      entry.totalImpressions += impressions;
      if (entry.samples.length < 5) entry.samples.push(query);
      ngramMap.set(ngram, { ...entry });
    }
  }

  return ngramMap;
}

/**
 * De-overlap candidates using actual query-set intersection.
 *
 * Two-pass approach:
 *   1. Mutual overlap — when two candidates share >= 60% of queries in BOTH
 *      directions (essentially the same group), keep the more specific name
 *      (more words in the pattern).
 *   2. Containment — when a smaller candidate's queries are >= 60% inside a
 *      larger candidate, remove the smaller one.
 */
function deoverlapByQuerySet(candidates, allQueries) {
  const querySetCache = new Map();
  function getQuerySet(candidate) {
    if (querySetCache.has(candidate.name)) return querySetCache.get(candidate.name);
    const regex = safeRegex(candidate.pattern);
    if (!regex) { querySetCache.set(candidate.name, new Set()); return new Set(); }
    const matching = new Set();
    for (const q of allQueries) {
      if (regex.test(q.query)) matching.add(q.query);
    }
    querySetCache.set(candidate.name, matching);
    return matching;
  }

  function overlapRatio(setA, setB) {
    if (setA.size === 0) return 0;
    let count = 0;
    for (const q of setA) { if (setB.has(q)) count++; }
    return count / setA.size;
  }

  function wordCount(candidate) {
    return candidate.pattern.split(/\\s\+|\\b|\s+/).filter((w) => w.length > 1).length;
  }

  // Pass 1: merge mutual overlaps — keep the more specific (longer) name
  const removed = new Set();
  const working = [...candidates];

  for (let i = 0; i < working.length; i++) {
    if (removed.has(working[i].name)) continue;
    const setA = getQuerySet(working[i]);
    for (let j = i + 1; j < working.length; j++) {
      if (removed.has(working[j].name)) continue;
      const setB = getQuerySet(working[j]);
      const aInB = overlapRatio(setA, setB);
      const bInA = overlapRatio(setB, setA);
      if (aInB >= OVERLAP_THRESHOLD && bInA >= OVERLAP_THRESHOLD) {
        const wordsA = wordCount(working[i]);
        const wordsB = wordCount(working[j]);
        if (wordsB > wordsA) {
          removed.add(working[i].name);
          break;
        }
        removed.add(working[j].name);
      }
    }
  }

  // Pass 2: containment — larger absorbs smaller
  const surviving = working.filter((c) => !removed.has(c.name));
  const sorted = [...surviving].sort((a, b) => b.totalImpressions - a.totalImpressions);

  for (const candidate of sorted) {
    if (removed.has(candidate.name)) continue;
    const bigSet = getQuerySet(candidate);
    for (const other of sorted) {
      if (other.name === candidate.name || removed.has(other.name)) continue;
      if (other.totalImpressions >= candidate.totalImpressions) continue;
      const smallSet = getQuerySet(other);
      if (smallSet.size === 0) continue;
      if (overlapRatio(smallSet, bigSet) >= OVERLAP_THRESHOLD) {
        removed.add(other.name);
      }
    }
  }

  return working.filter((c) => !removed.has(c.name));
}

/**
 * Detect intent-based query groups.
 */
function detectIntentGroups(queries, minQueries) {
  const candidates = [];

  for (const [intentName, patterns] of Object.entries(INTENT_PATTERNS)) {
    const matched = queries.filter((q) =>
      patterns.some((p) => p.test(q.query))
    );

    if (matched.length < minQueries) continue;

    const regexParts = intentPatternToRegex(intentName);

    candidates.push({
      name: intentName,
      type: "intent",
      pattern: regexParts,
      queryCount: matched.length,
      totalImpressions: sumImpressions(matched),
      sampleQueries: matched.slice(0, 5).map((q) => q.query),
    });
  }

  return candidates;
}

function intentPatternToRegex(intentName) {
  const regexMap = {
    "local-intent": "\\bnear me\\b|\\bnear \\w+|\\bin \\w+",
    "informational": "\\bhow to\\b|\\bwhat is\\b|\\bwhat are\\b|\\bwhy\\b|\\bguide\\b|\\btutorial\\b",
    "commercial": "\\bcost\\b|\\bprice\\b|\\bfee\\b|\\bhow much\\b|\\bworth\\b|\\baverage\\b",
    "comparison": "\\bbest\\b|\\btop \\d+|\\breview|\\bvs\\b|\\bversus\\b|\\bcompared\\b",
  };
  return regexMap[intentName] ?? intentName;
}

/**
 * Deduplicate candidates by name. Keep the one with more impressions.
 */
function deduplicateCandidates(candidates) {
  const byName = new Map();
  for (const c of candidates) {
    const existing = byName.get(c.name);
    if (!existing || c.totalImpressions > existing.totalImpressions) {
      byName.set(c.name, c);
    }
  }
  return [...byName.values()];
}

function safeRegex(pattern) {
  try {
    return new RegExp(pattern, "i");
  } catch {
    return null;
  }
}

function isAllStopwords(ngram) {
  return ngram.split(" ").every((w) => STOPWORDS.has(w));
}

function toGroupName(text) {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9-\s]/g, "")
    .trim()
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
}

function buildNgramPattern(ngram) {
  const words = ngram.split(" ").map(escapeRegex);
  return words.join("\\s+");
}

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function sumImpressions(queries) {
  return queries.reduce((sum, q) => sum + q.impressions, 0);
}

function buildMeta(siteUrl, totalDistinctQueries, groupsCreated, groupsSkipped, dryRun) {
  return { siteUrl, totalDistinctQueries, groupsCreated, groupsSkipped, dryRun };
}
