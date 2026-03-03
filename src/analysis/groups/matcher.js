/**
 * Evaluates group rules against a value using OR/AND/NOT logic.
 *
 * OR rules form the base candidate set (any must match).
 * AND rules narrow (all must match).
 * NOT rules exclude (none must match).
 */
export function matchesGroup(value, rules) {
  const orRules = rules.filter((r) => r.combinator === "OR");
  const andRules = rules.filter((r) => r.combinator === "AND");
  const notRules = rules.filter((r) => r.combinator === "NOT");

  const passOr =
    orRules.length === 0 || orRules.some((r) => testPattern(r.pattern, value));

  const passAnd =
    andRules.length === 0 || andRules.every((r) => testPattern(r.pattern, value));

  const passNot =
    notRules.length === 0 || notRules.every((r) => !testPattern(r.pattern, value));

  return passOr && passAnd && passNot;
}

function testPattern(pattern, value) {
  try {
    return new RegExp(pattern, "i").test(value);
  } catch {
    return false;
  }
}
