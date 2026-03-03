import { ANALYSIS_DEFAULTS } from "../../utils/constants.js";

export function buildClusters(db, siteUrl, { threshold } = {}) {
  const simThreshold = threshold ?? ANALYSIS_DEFAULTS.SEMANTIC_THRESHOLD;

  const edges = db
    .prepare(
      "SELECT query_a, query_b, similarity FROM query_similarity WHERE site_url = ? AND similarity >= ?"
    )
    .all(siteUrl, simThreshold);

  const adjacency = new Map();

  for (const { query_a, query_b, similarity } of edges) {
    if (!adjacency.has(query_a)) adjacency.set(query_a, []);
    if (!adjacency.has(query_b)) adjacency.set(query_b, []);
    adjacency.get(query_a).push({ query: query_b, similarity });
    adjacency.get(query_b).push({ query: query_a, similarity });
  }

  const visited = new Set();
  const clusters = [];
  let clusterId = 0;

  for (const query of adjacency.keys()) {
    if (visited.has(query)) continue;

    const component = [];
    const stack = [query];

    while (stack.length > 0) {
      const current = stack.pop();
      if (visited.has(current)) continue;
      visited.add(current);

      const maxSim = (adjacency.get(current) ?? [])
        .reduce((max, e) => Math.max(max, e.similarity), 0);

      component.push({ query: current, score: maxSim });

      for (const neighbor of adjacency.get(current) ?? []) {
        if (!visited.has(neighbor.query)) {
          stack.push(neighbor.query);
        }
      }
    }

    if (component.length >= 2) {
      clusters.push({ clusterId, members: component });
      clusterId++;
    }
  }

  return clusters;
}
