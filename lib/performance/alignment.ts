export type GoalLevel = "company" | "org" | "personal";
type GoalNode = Readonly<{ id: string; accountGroupId: string; level: GoalLevel }>;

type AlignmentReason = "cross_enterprise" | "self_parent" | "cycle" | "invalid_level" | "parent_required";
type AlignmentResult = Readonly<{ valid: boolean; crossLevel: boolean; reason: AlignmentReason | null }>;

/** The repository must supply ancestors from an authorized tenant query, never from the client. */
export function validateGoalAlignment(child: GoalNode, parent: GoalNode | null, ancestorIds: ReadonlyArray<string>): AlignmentResult {
  const reject = (reason: AlignmentReason): AlignmentResult => ({ valid: false, crossLevel: false, reason });
  if (!parent) return child.level === "company"
    ? { valid: true, crossLevel: false, reason: null } : reject("parent_required");
  if (child.accountGroupId !== parent.accountGroupId) return reject("cross_enterprise");
  if (child.id === parent.id) return reject("self_parent");
  if (ancestorIds.includes(child.id)) return reject("cycle");
  if ((child.level === "org" && parent.level === "company")
    || (child.level === "personal" && (parent.level === "company" || parent.level === "org"))) {
    return { valid: true, crossLevel: child.level === "personal" && parent.level === "company", reason: null };
  }
  return reject("invalid_level");
}
