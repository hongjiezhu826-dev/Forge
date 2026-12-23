import type { Checkin, GoalItem, ProbationCase } from "./types";

// Sum the reported decimal values exactly before converting the result for display.
function sumAmounts(values: number[]): number {
  let coefficient = BigInt(0);
  let exponent = 0;
  for (const value of values) {
    const [mantissa, power = "0"] = String(value).split("e");
    const [integer, fraction = ""] = mantissa.split(".");
    const itemExponent = Number(power) - fraction.length;
    const scale = Math.min(exponent, itemExponent);
    coefficient =
      coefficient * BigInt(10) ** BigInt(exponent - scale) +
      BigInt(integer + fraction) * BigInt(10) ** BigInt(itemExponent - scale);
    exponent = scale;
  }
  return Number(coefficient.toString() + "e" + exponent);
}

export function openSupplementAmount(
  record: ProbationCase,
  entry: Checkin,
): number {
  if (entry.status === "pending") return 0;
  const goal = record.versions
    .find((v) => v.number === entry.version)
    ?.items.find((g) => g.id === entry.goalId);
  if (!goal) return 0;
  const children = record.checkins.filter(
    (next) => next.previousId === entry.id,
  );
  if (goal.kind !== "quantity")
    return entry.status === "supplement" && !children.length ? 1 : 0;
  return sumAmounts([
    entry.amount ?? 0,
    -(entry.acceptedAmount ?? 0),
    ...children.map((c) => -(c.amount ?? 0)),
  ]);
}

export function goalEvidence(
  record: ProbationCase,
  version: number,
  goal: GoalItem,
): Checkin[] {
  const carry = new Set(goal.carryIds);
  return record.checkins.filter(
    (c) =>
      c.goalId === goal.id &&
      (c.version === version || (carry.has(c.id) && c.status === "accepted")),
  );
}

export function goalProgress(
  record: ProbationCase,
  versionNumber: number,
  goalId: string,
  frozenIds?: readonly string[],
): {
  accepted: number | null;
  pending: number;
  met: boolean | null;
} {
  const goal = record.versions
    .find((v) => v.number === versionNumber)
    ?.items.find((g) => g.id === goalId);
  if (!goal) return { accepted: null, pending: 0, met: null };
  const evidence = goalEvidence(record, versionNumber, goal).filter(
    (c) => !frozenIds || frozenIds.includes(c.id),
  );
  const verified = evidence.filter((c) => c.status === "accepted");
  if (goal.kind === "quantity") {
    const accepted = sumAmounts(verified.map((c) => c.acceptedAmount ?? 0));
    // A supplemental submission accounts for part of its original batch.
    const pending = frozenIds
      ? 0
      : sumAmounts(
          evidence
            .filter((c) => c.version === versionNumber)
            .flatMap((c) => {
              const submitted = c.previousId ? 0 : (c.amount ?? 0);
              return [submitted, -(c.acceptedAmount ?? 0)];
            }),
        );
    return {
      accepted,
      pending,
      met: goal.target === null ? null : accepted >= goal.target,
    };
  }
  const replaced = new Set(evidence.map((c) => c.previousId).filter(Boolean));
  const open = evidence.filter(
    (c) => c.version === versionNumber && !replaced.has(c.id),
  );
  const pending = open.filter((c) => c.status !== "accepted").length;
  if (goal.kind === "deliverable") {
    return {
      accepted: verified.length || null,
      pending,
      met: verified.length ? true : null,
    };
  }
  // A threshold uses the most recently verified reading, including corrections.
  const last = verified.reduce<Checkin | undefined>(
    (latest, c) =>
      !latest || (c.reviewed?.at ?? "") >= (latest.reviewed?.at ?? "")
        ? c
        : latest,
    undefined,
  );
  const accepted = last?.acceptedAmount ?? null;
  const met =
    accepted === null || goal.target === null
      ? null
      : goal.direction === "lte"
        ? accepted <= goal.target
        : accepted >= goal.target;
  return { accepted, pending, met };
}
