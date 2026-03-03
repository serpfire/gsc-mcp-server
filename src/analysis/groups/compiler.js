/**
 * Compiles group rules into SQL WHERE clause fragments using REGEXP.
 * Returns { clause: string, params: [] } for injection into queries.
 */
export function compileGroupToSql(rules, column) {
  const orRules = rules.filter((r) => r.combinator === "OR");
  const andRules = rules.filter((r) => r.combinator === "AND");
  const notRules = rules.filter((r) => r.combinator === "NOT");

  const parts = [];
  const params = [];

  if (orRules.length > 0) {
    const orParts = orRules.map((r) => {
      params.push(r.pattern);
      return `${column} REGEXP ?`;
    });
    parts.push(`(${orParts.join(" OR ")})`);
  }

  for (const r of andRules) {
    params.push(r.pattern);
    parts.push(`${column} REGEXP ?`);
  }

  for (const r of notRules) {
    params.push(r.pattern);
    parts.push(`NOT (${column} REGEXP ?)`);
  }

  if (parts.length === 0) {
    return { clause: "1=1", params: [] };
  }

  return { clause: parts.join(" AND "), params };
}
