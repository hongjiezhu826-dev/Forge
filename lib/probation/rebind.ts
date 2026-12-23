import type { Actor, Person, ProbationCase } from "./types";
import { conflict, note } from "./validation";

export function rebindCase(
  record: ProbationCase,
  candidate: Person,
  reason: unknown,
  actor: Actor,
): ProbationCase {
  if (record.stage === "archived") conflict("归档后无法更换确认账号。");
  const explanation = note(reason, true);
  const next = structuredClone(record);
  const version = next.pendingVersion;
  if (version !== null) {
    const proposed = next.versions.find((v) => v.number === version);
    if (!proposed || !["draft", "offered"].includes(proposed.status))
      conflict("拟议版本已变化。");
    if (record.employeeUserId || proposed.status === "offered") {
      proposed.status = "withdrawn";
      proposed.feedback = "员工账号绑定已复核，请主管重新发出目标。";
      next.pendingVersion = null;
    }
  }
  next.events.push({
    id: actor.eventId,
    at: actor.now,
    actor: { id: actor.userId, name: actor.name },
    action: "rebind",
    note:
      (record.employeeUserId
        ? record.employeeUserId + " → "
        : "首次关联本人账号 ") +
      candidate.id +
      "。" +
      explanation,
    version,
    internal: true,
  });
  next.employeeUserId = candidate.id;
  next.updatedAt = actor.now;
  next.revision++;
  return next;
}
