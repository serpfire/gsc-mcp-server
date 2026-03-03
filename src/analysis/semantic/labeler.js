const STOP_WORDS = new Set([
  "a", "an", "the", "and", "or", "but", "in", "on", "at", "to", "for",
  "of", "with", "by", "from", "is", "it", "as", "be", "was", "are",
  "how", "what", "when", "where", "why", "who", "which", "that", "this",
  "do", "does", "can", "will", "not", "no", "vs", "your", "my",
]);

export function labelCluster(members) {
  const wordFreq = new Map();

  for (const { query } of members) {
    const words = query
      .toLowerCase()
      .split(/\s+/)
      .filter((w) => w.length > 1 && !STOP_WORDS.has(w));

    for (const word of words) {
      wordFreq.set(word, (wordFreq.get(word) ?? 0) + 1);
    }
  }

  const sorted = [...wordFreq.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([word]) => word);

  return sorted.join(" ");
}
