import { GscError } from "../../utils/errors.js";

export function createGroup(db, { siteUrl, name, dimension, description, rules }) {
  validateRules(rules);

  const insertGroup = db.prepare(`
    INSERT INTO groups (site_url, name, dimension, description)
    VALUES (?, ?, ?, ?)
  `);

  const insertRule = db.prepare(`
    INSERT INTO group_rules (group_id, combinator, pattern, sort_order)
    VALUES (?, ?, ?, ?)
  `);

  const result = db.transaction(() => {
    const { lastInsertRowid } = insertGroup.run(siteUrl, name, dimension, description ?? null);
    const groupId = Number(lastInsertRowid);

    for (let i = 0; i < rules.length; i++) {
      insertRule.run(groupId, rules[i].combinator ?? "OR", rules[i].pattern, i);
    }

    return groupId;
  })();

  return getGroup(db, { siteUrl, groupId: result });
}

export function listGroups(db, { siteUrl, dimension }) {
  const whereClause = dimension
    ? "WHERE site_url = ? AND dimension = ?"
    : "WHERE site_url = ?";

  const params = dimension ? [siteUrl, dimension] : [siteUrl];

  return db
    .prepare(`SELECT id, site_url, name, dimension, description, created_at, updated_at FROM groups ${whereClause} ORDER BY dimension, name`)
    .all(...params);
}

export function getGroup(db, { siteUrl, groupId, name, dimension }) {
  let group;

  if (groupId) {
    group = db
      .prepare("SELECT * FROM groups WHERE id = ? AND site_url = ?")
      .get(groupId, siteUrl);
  } else if (name && dimension) {
    group = db
      .prepare("SELECT * FROM groups WHERE site_url = ? AND name = ? AND dimension = ?")
      .get(siteUrl, name, dimension);
  }

  if (!group) {
    throw new GscError("Group not found", { code: "GROUP_NOT_FOUND", statusCode: 404 });
  }

  const rules = db
    .prepare("SELECT id, combinator, pattern, sort_order FROM group_rules WHERE group_id = ? ORDER BY sort_order")
    .all(group.id);

  return { ...group, rules };
}

export function updateGroup(db, { siteUrl, groupId, description, rules }) {
  const existing = db
    .prepare("SELECT id FROM groups WHERE id = ? AND site_url = ?")
    .get(groupId, siteUrl);

  if (!existing) {
    throw new GscError("Group not found", { code: "GROUP_NOT_FOUND", statusCode: 404 });
  }

  if (rules) {
    validateRules(rules);
  }

  const insertRule = db.prepare(`
    INSERT INTO group_rules (group_id, combinator, pattern, sort_order)
    VALUES (?, ?, ?, ?)
  `);

  db.transaction(() => {
    if (description !== undefined) {
      db.prepare("UPDATE groups SET description = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now') WHERE id = ?")
        .run(description, groupId);
    }

    if (rules) {
      db.prepare("DELETE FROM group_rules WHERE group_id = ?").run(groupId);

      for (let i = 0; i < rules.length; i++) {
        insertRule.run(groupId, rules[i].combinator ?? "OR", rules[i].pattern, i);
      }

      db.prepare("UPDATE groups SET updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now') WHERE id = ?")
        .run(groupId);
    }
  })();

  return getGroup(db, { siteUrl, groupId });
}

export function deleteGroup(db, { siteUrl, groupId }) {
  const result = db
    .prepare("DELETE FROM groups WHERE id = ? AND site_url = ?")
    .run(groupId, siteUrl);

  if (result.changes === 0) {
    throw new GscError("Group not found", { code: "GROUP_NOT_FOUND", statusCode: 404 });
  }

  return { deleted: true, groupId };
}

export function testGroup(db, { siteUrl, groupId, limit = 20 }) {
  const group = getGroup(db, { siteUrl, groupId });
  const column = group.dimension === "page" ? "page" : "query";

  const allValues = db
    .prepare(`SELECT DISTINCT ${column} AS value FROM performance WHERE site_url = ?`)
    .all(siteUrl);

  const { orRules, andRules, notRules } = categorizeRules(group.rules);
  const matches = [];
  const nonMatches = [];

  for (const { value } of allValues) {
    if (evaluateRules(value, orRules, andRules, notRules)) {
      matches.push(value);
    } else {
      nonMatches.push(value);
    }
  }

  return {
    group: { id: group.id, name: group.name, dimension: group.dimension },
    totalValues: allValues.length,
    matchCount: matches.length,
    matchRate: allValues.length > 0 ? matches.length / allValues.length : 0,
    sampleMatches: matches.slice(0, limit),
    sampleNonMatches: nonMatches.slice(0, limit),
  };
}

function categorizeRules(rules) {
  return {
    orRules: rules.filter((r) => r.combinator === "OR"),
    andRules: rules.filter((r) => r.combinator === "AND"),
    notRules: rules.filter((r) => r.combinator === "NOT"),
  };
}

function evaluateRules(value, orRules, andRules, notRules) {
  const matchesOr =
    orRules.length === 0 || orRules.some((r) => testPattern(r.pattern, value));

  const matchesAnd =
    andRules.length === 0 || andRules.every((r) => testPattern(r.pattern, value));

  const matchesNot =
    notRules.length === 0 || notRules.every((r) => !testPattern(r.pattern, value));

  return matchesOr && matchesAnd && matchesNot;
}

function testPattern(pattern, value) {
  try {
    return new RegExp(pattern, "i").test(value);
  } catch {
    return false;
  }
}

function validateRules(rules) {
  if (!rules || rules.length === 0) {
    throw new GscError("At least one rule is required", {
      code: "INVALID_RULES",
      statusCode: 400,
    });
  }

  for (const rule of rules) {
    if (!rule.pattern) {
      throw new GscError("Each rule must have a pattern", {
        code: "INVALID_RULES",
        statusCode: 400,
      });
    }
    try {
      new RegExp(rule.pattern);
    } catch {
      throw new GscError(`Invalid regex pattern: ${rule.pattern}`, {
        code: "INVALID_PATTERN",
        statusCode: 400,
      });
    }
  }
}
