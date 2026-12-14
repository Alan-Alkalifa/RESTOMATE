/**
 * Does a customer's choice fit a modifier group's rule? One validator, shared by the menu screens
 * and by orders (M3), so both agree. The database stores the bounds (`min_select` is 0 or more,
 * `max_select` is at least 1 and at least `min_select`); it can't see a selection, so this does.
 * Pure: no server-only import, safe in a client component.
 *
 * - A required single choice is `min 1, max 1`: exactly one.
 * - An optional multi choice is `min 0, max N`: none up to N.
 * - Each modifier can be picked once (no quantity), and only from the group's own modifiers.
 */

export type SelectionRule = {
  minSelect: number;
  maxSelect: number;
  /** The ids a customer may pick now: the group's active modifiers. */
  modifierIds: readonly string[];
};

export type SelectionProblem =
  /** Fewer than `minSelect` picked. */
  | "too_few"
  /** More than `maxSelect` picked. */
  | "too_many"
  /** The same modifier picked twice. */
  | "duplicate"
  /** A modifier that isn't one of the group's active ones. */
  | "unknown_modifier";

export type SelectionResult = { ok: true } | { ok: false; problem: SelectionProblem };

const bad = (problem: SelectionProblem): SelectionResult => ({ ok: false, problem });

export function validateSelection(
  rule: SelectionRule,
  selected: readonly string[],
): SelectionResult {
  const allowed = new Set(rule.modifierIds);
  const seen = new Set<string>();
  for (const id of selected) {
    if (!allowed.has(id)) return bad("unknown_modifier");
    if (seen.has(id)) return bad("duplicate");
    seen.add(id);
  }
  if (seen.size < rule.minSelect) return bad("too_few");
  if (seen.size > rule.maxSelect) return bad("too_many");
  return { ok: true };
}

/**
 * Every group an item has, at once. `groups` is the item's groups by id; `selectedByGroup` holds
 * the picks per group (a missing group means nothing picked, which a group with a minimum refuses).
 * A pick for a group the item doesn't have is `unknown_group`.
 */
export type ItemSelectionProblem = { groupId: string; problem: SelectionProblem | "unknown_group" };

export function validateItemSelections(
  groups: ReadonlyMap<string, SelectionRule>,
  selectedByGroup: ReadonlyMap<string, readonly string[]>,
): { ok: true } | { ok: false; problems: ItemSelectionProblem[] } {
  const problems: ItemSelectionProblem[] = [];
  for (const groupId of selectedByGroup.keys()) {
    if (!groups.has(groupId)) problems.push({ groupId, problem: "unknown_group" });
  }
  for (const [groupId, rule] of groups) {
    const result = validateSelection(rule, selectedByGroup.get(groupId) ?? []);
    if (!result.ok) problems.push({ groupId, problem: result.problem });
  }
  return problems.length === 0 ? { ok: true } : { ok: false, problems };
}
