import { ANALYSIS_DEFAULTS } from "../../utils/constants.js";

const STOP_WORDS = new Set([
  "a", "an", "the", "and", "or", "but", "in", "on", "at", "to", "for",
  "of", "with", "by", "from", "is", "it", "as", "be", "was", "are",
  "how", "what", "when", "where", "why", "who", "which", "that", "this",
  "do", "does", "can", "will", "not", "no", "vs", "your", "my",
]);

export function computeSimilarities(db, siteUrl, { threshold, maxQueriesPerPage } = {}) {
  const simThreshold = threshold ?? ANALYSIS_DEFAULTS.SEMANTIC_THRESHOLD;
  const maxPerPage = maxQueriesPerPage ?? ANALYSIS_DEFAULTS.SEMANTIC_MAX_QUERIES_PER_PAGE;

  const queries = db
    .prepare("SELECT DISTINCT query FROM performance WHERE site_url = ?")
    .all(siteUrl)
    .map((r) => r.query);

  const queryPages = buildQueryPages(db, siteUrl, maxPerPage);

  const insertSim = db.prepare(`
    INSERT OR REPLACE INTO query_similarity (site_url, query_a, query_b, similarity, method)
    VALUES (?, ?, ?, ?, 'combined')
  `);

  db.prepare("DELETE FROM query_similarity WHERE site_url = ?").run(siteUrl);

  let pairCount = 0;

  const insertBatch = db.transaction((pairs) => {
    for (const { a, b, similarity } of pairs) {
      const [qa, qb] = a < b ? [a, b] : [b, a];
      insertSim.run(siteUrl, qa, qb, similarity);
    }
  });

  const batchBuffer = [];
  const BATCH_SIZE = 500;

  for (let i = 0; i < queries.length; i++) {
    for (let j = i + 1; j < queries.length; j++) {
      const a = queries[i];
      const b = queries[j];

      const wordSim = jaccardWords(a, b);
      const ngramSim = jaccardNgrams(a, b, 3);
      const cooccurSim = jaccardSets(queryPages.get(a), queryPages.get(b));

      const combined = 0.25 * wordSim + 0.15 * ngramSim + 0.60 * cooccurSim;

      if (combined >= simThreshold) {
        batchBuffer.push({ a, b, similarity: Math.round(combined * 10000) / 10000 });

        if (batchBuffer.length >= BATCH_SIZE) {
          insertBatch(batchBuffer.splice(0));
        }

        pairCount++;
      }
    }
  }

  if (batchBuffer.length > 0) {
    insertBatch(batchBuffer);
  }

  return { queryCount: queries.length, pairCount };
}

function buildQueryPages(db, siteUrl, maxPerPage) {
  const rows = db
    .prepare(`
      SELECT query, page, COUNT(*) AS cnt
      FROM performance
      WHERE site_url = ?
      GROUP BY query, page
    `)
    .all(siteUrl);

  const pageCounts = new Map();
  for (const row of rows) {
    pageCounts.set(row.page, (pageCounts.get(row.page) ?? 0) + 1);
  }

  const queryPages = new Map();
  for (const row of rows) {
    if ((pageCounts.get(row.page) ?? 0) > maxPerPage) continue;

    if (!queryPages.has(row.query)) {
      queryPages.set(row.query, new Set());
    }
    queryPages.get(row.query).add(row.page);
  }

  return queryPages;
}

function tokenize(text) {
  return text
    .toLowerCase()
    .split(/\s+/)
    .filter((w) => w.length > 0 && !STOP_WORDS.has(w));
}

function jaccardWords(a, b) {
  const setA = new Set(tokenize(a));
  const setB = new Set(tokenize(b));
  return jaccard(setA, setB);
}

function charNgrams(text, n) {
  const normalized = text.toLowerCase().replace(/\s+/g, " ");
  const grams = new Set();
  for (let i = 0; i <= normalized.length - n; i++) {
    grams.add(normalized.substring(i, i + n));
  }
  return grams;
}

function jaccardNgrams(a, b, n) {
  return jaccard(charNgrams(a, n), charNgrams(b, n));
}

function jaccardSets(setA, setB) {
  if (!setA || !setB || setA.size === 0 || setB.size === 0) return 0;
  return jaccard(setA, setB);
}

function jaccard(setA, setB) {
  if (setA.size === 0 && setB.size === 0) return 0;
  let intersection = 0;
  for (const item of setA) {
    if (setB.has(item)) intersection++;
  }
  const union = setA.size + setB.size - intersection;
  return union === 0 ? 0 : intersection / union;
}
