import { assertFreshData } from "./shared.js";
import { createGroup, listGroups } from "./groups/manager.js";
import { ANALYSIS_DEFAULTS } from "../utils/constants.js";

const OVERLAP_THRESHOLD = 0.6;

/** Common URL structural words that don't represent content topics. */
const PATH_STOPWORDS = new Set([
  "page", "post", "the", "and", "for", "you", "your", "our", "with",
  "from", "this", "that", "www", "html", "php", "asp", "aspx", "htm",
  "index", "default", "feed", "rss", "amp", "tag", "tags",
  "content", "uploads", "wp", "sites", "assets", "images", "img",
  "static", "media", "files", "docs", "lib", "css", "js",
]);

/**
 * Analyze all distinct page URLs in cached data and create URL segment groups
 * based on structural patterns discovered in the URL paths.
 *
 * Three detection strategies:
 *   1. Directory segments — pages sharing a first-level path directory (e.g. /blog/, /es/)
 *   2. Path keywords — 2-word phrases appearing anywhere in URL paths across many pages
 *   3. Slug prefixes — flat URLs sharing a hyphenated prefix (e.g. /car-accident-*, /average-settlement-*)
 */
export async function autoSegmentPages({ db }, params) {
  const {
    siteUrl,
    minPages = ANALYSIS_DEFAULTS.AUTO_SEGMENT_MIN_PAGES,
    minSharePct = ANALYSIS_DEFAULTS.AUTO_SEGMENT_MIN_SHARE_PCT,
    maxSegments = ANALYSIS_DEFAULTS.AUTO_SEGMENT_MAX_SEGMENTS,
    dryRun = false,
  } = params;

  assertFreshData(db, siteUrl, "1900-01-01", "2999-12-31");

  const rows = db
    .prepare("SELECT DISTINCT page FROM performance WHERE site_url = ?")
    .all(siteUrl);

  const allPages = rows.map((r) => r.page);
  const deduped = deduplicateByPath(allPages);
  const totalPages = deduped.length;

  if (totalPages === 0) {
    return { segments: [], metadata: buildMeta(siteUrl, 0, 0, 0, dryRun) };
  }

  const existingGroups = listGroups(db, { siteUrl, dimension: "page" });
  const existingNames = new Set(existingGroups.map((g) => g.name));

  const parsed = deduped.map((url) => ({ url, parsed: parseUrlPath(url) })).filter((p) => p.parsed);

  const directoryCandidates = detectDirectorySegments(parsed, totalPages, minPages, minSharePct);
  const keywordCandidates = detectPathKeywords(parsed, totalPages, minPages);
  const slugCandidates = detectSlugPrefixes(parsed, totalPages, minPages);

  const merged = [...directoryCandidates, ...keywordCandidates, ...slugCandidates];
  const allCandidates = deoverlapCandidates(deduplicateCandidates(merged), parsed);
  const sorted = allCandidates.sort((a, b) => b.pageCount - a.pageCount);
  const capped = sorted.slice(0, maxSegments);

  let created = 0;
  let skipped = 0;

  const segments = capped.map((candidate) => {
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
      dimension: "page",
      description: `Auto-detected: ${candidate.pageCount} pages (${round(candidate.shareOfTotal * 100, 1)}% of site)`,
      rules: [{ combinator: "OR", pattern: candidate.pattern }],
    });

    created++;
    return { ...candidate, status: "created" };
  });

  return {
    segments,
    metadata: buildMeta(siteUrl, totalPages, created, skipped, dryRun),
  };
}

/**
 * Strategy 1: Detect directory-based segments.
 * Pages under a shared first-level path component (e.g. /blog/*, /es/*).
 * Only considers pages with depth >= 2 (a directory AND something beneath it).
 */
function detectDirectorySegments(parsed, totalPages, minPages, minSharePct) {
  const buckets = new Map();

  for (const { url, parsed: p } of parsed) {
    if (p.segments.length < 2) continue;
    const dir = p.segments[0];
    const bucket = buckets.get(dir) ?? [];
    bucket.push(url);
    buckets.set(dir, bucket);
  }

  const candidates = [];
  for (const [dir, pages] of buckets) {
    if (pages.length < minPages) continue;
    if (pages.length / totalPages < minSharePct) continue;

    candidates.push({
      name: toGroupName(dir),
      pattern: `/${escapeRegex(dir)}/`,
      pageCount: pages.length,
      shareOfTotal: round(pages.length / totalPages, 4),
      samplePages: pages.slice(0, 5),
    });
  }

  return candidates;
}

/**
 * Strategy 2: Detect keyword n-gram patterns anywhere in URL paths.
 * Extracts 2-word hyphenated phrases from all path segments (any depth),
 * counts how many distinct pages contain each phrase, and returns those
 * exceeding minPages. This catches topic clusters like "car-accident"
 * regardless of where the phrase appears in the URL.
 */
function detectPathKeywords(parsed, totalPages, minPages) {
  const bigramPages = new Map();

  for (const { url, parsed: p } of parsed) {
    const allWords = p.segments.flatMap((seg) =>
      seg.split("-").filter((w) => w.length > 2 && !PATH_STOPWORDS.has(w))
    );

    const seenBigrams = new Set();
    for (let i = 0; i < allWords.length - 1; i++) {
      const bigram = `${allWords[i]}-${allWords[i + 1]}`;
      if (seenBigrams.has(bigram)) continue;
      seenBigrams.add(bigram);

      const bucket = bigramPages.get(bigram) ?? [];
      bucket.push(url);
      bigramPages.set(bigram, bucket);
    }
  }

  const candidates = [];
  for (const [bigram, pages] of bigramPages) {
    if (pages.length < minPages) continue;

    candidates.push({
      name: toGroupName(bigram),
      pattern: bigram.split("-").map(escapeRegex).join("[\\-/]"),
      pageCount: pages.length,
      shareOfTotal: round(pages.length / totalPages, 4),
      samplePages: pages.slice(0, 5),
    });
  }

  return candidates;
}

/**
 * Strategy 3: Detect slug prefix patterns in flat URLs.
 * For depth-1 pages (e.g. /car-accident-lawyer/), split the slug on hyphens,
 * extract 2-word and 3-word prefixes, score by frequency.
 */
function detectSlugPrefixes(parsed, totalPages, minPages) {
  const flatPages = parsed.filter((p) => p.parsed.segments.length === 1);
  if (flatPages.length === 0) return [];

  const bigramBuckets = new Map();
  const trigramBuckets = new Map();

  for (const { url, parsed: p } of flatPages) {
    const slug = p.segments[0];
    const words = slug.split("-").filter((w) => w.length > 0);

    if (words.length >= 2) {
      const bigram = words.slice(0, 2).join("-");
      const bucket = bigramBuckets.get(bigram) ?? [];
      bucket.push(url);
      bigramBuckets.set(bigram, bucket);
    }

    if (words.length >= 3) {
      const trigram = words.slice(0, 3).join("-");
      const bucket = trigramBuckets.get(trigram) ?? [];
      bucket.push(url);
      trigramBuckets.set(trigram, bucket);
    }
  }

  const rawCandidates = [];

  for (const [prefix, pages] of bigramBuckets) {
    if (pages.length < minPages) continue;
    rawCandidates.push({ prefix, words: 2, pages });
  }

  for (const [prefix, pages] of trigramBuckets) {
    if (pages.length < minPages) continue;
    rawCandidates.push({ prefix, words: 3, pages });
  }

  return rawCandidates.map((entry) => ({
    name: toGroupName(entry.prefix),
    pattern: `/${escapeRegex(entry.prefix)}`,
    pageCount: entry.pages.length,
    shareOfTotal: round(entry.pages.length / totalPages, 4),
    samplePages: entry.pages.slice(0, 5),
  }));
}

/**
 * Deduplicate candidates by name. If multiple strategies produce the same
 * group name, keep the one matching the most pages.
 */
function deduplicateCandidates(candidates) {
  const byName = new Map();
  for (const c of candidates) {
    const existing = byName.get(c.name);
    if (!existing || c.pageCount > existing.pageCount) {
      byName.set(c.name, c);
    }
  }
  return [...byName.values()];
}

/**
 * De-overlap candidates using actual page-set intersection.
 * If a smaller candidate's matching pages are >= 60% contained within
 * a larger candidate, remove the smaller one. Processes largest-first
 * so bigger groups survive.
 */
function deoverlapCandidates(candidates, parsed) {
  const sorted = [...candidates].sort((a, b) => b.pageCount - a.pageCount);

  const pageSetCache = new Map();
  function getPageSet(candidate) {
    if (pageSetCache.has(candidate.name)) return pageSetCache.get(candidate.name);
    const regex = safeRegex(candidate.pattern);
    if (!regex) { pageSetCache.set(candidate.name, new Set()); return new Set(); }
    const matching = new Set(parsed.filter((p) => regex.test(p.url)).map((p) => p.url));
    pageSetCache.set(candidate.name, matching);
    return matching;
  }

  const kept = [];
  const removed = new Set();

  for (const candidate of sorted) {
    if (removed.has(candidate.name)) continue;
    kept.push(candidate);

    const bigSet = getPageSet(candidate);
    for (const other of sorted) {
      if (other.name === candidate.name || removed.has(other.name)) continue;
      if (other.pageCount >= candidate.pageCount) continue;

      const smallSet = getPageSet(other);
      if (smallSet.size === 0) continue;

      let overlap = 0;
      for (const url of smallSet) {
        if (bigSet.has(url)) overlap++;
      }
      if (overlap / smallSet.size >= OVERLAP_THRESHOLD) {
        removed.add(other.name);
      }
    }
  }

  return kept;
}

/**
 * Deduplicate page URLs by stripping hash fragments and query strings.
 * GSC can report /page/#section1, /page/?utm_source=x as distinct pages,
 * but for structural pattern detection they are the same physical page.
 */
function deduplicateByPath(urls) {
  const seen = new Set();
  const result = [];

  for (const raw of urls) {
    try {
      const url = new URL(raw);
      const canonical = `${url.origin}${url.pathname}`;
      if (seen.has(canonical)) continue;
      seen.add(canonical);
      result.push(canonical);
    } catch {
      if (!seen.has(raw)) {
        seen.add(raw);
        result.push(raw);
      }
    }
  }

  return result;
}

/**
 * Parse a URL and return the host and non-empty path segments.
 */
function parseUrlPath(urlStr) {
  try {
    const url = new URL(urlStr);
    const segments = url.pathname
      .split("/")
      .filter((s) => s.length > 0);
    return { host: url.hostname, segments };
  } catch {
    return null;
  }
}

function safeRegex(pattern) {
  try {
    return new RegExp(pattern, "i");
  } catch {
    return null;
  }
}

function toGroupName(component) {
  return component
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
}

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function round(val, decimals) {
  if (val == null) return 0;
  const factor = 10 ** decimals;
  return Math.round(val * factor) / factor;
}

function buildMeta(siteUrl, totalDistinctPages, segmentsCreated, segmentsSkipped, dryRun) {
  return { siteUrl, totalDistinctPages, segmentsCreated, segmentsSkipped, dryRun };
}
