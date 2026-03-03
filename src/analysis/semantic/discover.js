import { assertFreshData } from "../shared.js";
import { computeSimilarities } from "./similarity.js";
import { buildClusters } from "./clustering.js";
import { labelCluster } from "./labeler.js";

export async function discoverQueryGroups({ db }, params) {
  const {
    siteUrl,
    threshold,
    maxQueriesPerPage,
  } = params;

  assertFreshData(db, siteUrl, "1900-01-01", "2999-12-31");

  const simResult = computeSimilarities(db, siteUrl, { threshold, maxQueriesPerPage });
  const clusters = buildClusters(db, siteUrl, { threshold });

  db.prepare("DELETE FROM semantic_clusters WHERE site_url = ?").run(siteUrl);

  const insertCluster = db.prepare(`
    INSERT INTO semantic_clusters (site_url, cluster_id, cluster_label, query, score)
    VALUES (?, ?, ?, ?, ?)
  `);

  const insertBatch = db.transaction((entries) => {
    for (const entry of entries) {
      insertCluster.run(entry.siteUrl, entry.clusterId, entry.label, entry.query, entry.score);
    }
  });

  const results = [];

  for (const cluster of clusters) {
    const label = labelCluster(cluster.members);
    const entries = cluster.members.map((m) => ({
      siteUrl,
      clusterId: cluster.clusterId,
      label,
      query: m.query,
      score: m.score,
    }));
    insertBatch(entries);

    results.push({
      clusterId: cluster.clusterId,
      label,
      queryCount: cluster.members.length,
      queries: cluster.members
        .sort((a, b) => b.score - a.score)
        .slice(0, 10)
        .map((m) => ({ query: m.query, score: m.score })),
    });
  }

  return {
    clusters: results.sort((a, b) => b.queryCount - a.queryCount),
    metadata: {
      siteUrl,
      totalQueries: simResult.queryCount,
      similarPairs: simResult.pairCount,
      clusterCount: results.length,
    },
  };
}

export async function promoteClusterToGroup({ db }, params) {
  const { siteUrl, clusterId, groupName } = params;

  const members = db
    .prepare(
      "SELECT query FROM semantic_clusters WHERE site_url = ? AND cluster_id = ?"
    )
    .all(siteUrl, clusterId);

  if (members.length === 0) {
    throw new Error(`Cluster ${clusterId} not found for ${siteUrl}. Run discover_query_groups first.`);
  }

  const pattern = members
    .map((m) => escapeRegex(m.query))
    .join("|");

  const insertGroup = db.prepare(`
    INSERT INTO groups (site_url, name, dimension, description)
    VALUES (?, ?, 'query', ?)
  `);

  const insertRule = db.prepare(`
    INSERT INTO group_rules (group_id, combinator, pattern, sort_order)
    VALUES (?, 'OR', ?, 0)
  `);

  const groupId = db.transaction(() => {
    const label = db
      .prepare("SELECT cluster_label FROM semantic_clusters WHERE site_url = ? AND cluster_id = ? LIMIT 1")
      .get(siteUrl, clusterId)?.cluster_label ?? groupName;

    const { lastInsertRowid } = insertGroup.run(
      siteUrl,
      groupName,
      `Auto-generated from semantic cluster: ${label} (${members.length} queries)`
    );
    const id = Number(lastInsertRowid);
    insertRule.run(id, `^(${pattern})$`);
    return id;
  })();

  return {
    groupId,
    name: groupName,
    dimension: "query",
    queryCount: members.length,
    pattern: `^(${pattern})$`,
  };
}

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
