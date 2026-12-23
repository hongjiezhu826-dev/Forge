import { describe, expect, it } from "vitest";

const policy = await import("../../app/recruitment/recyclePolicy").catch(() => ({})) as Record<string, unknown>;

describe("recruitment recycle purge policy", () => {
  it("keeps permanent deletion unavailable until the 30-day deadline", () => {
    expect(typeof policy.recruitmentRecyclePurgeDeadline).toBe("function");
    expect(typeof policy.isRecruitmentRecyclePurgeDue).toBe("function");

    const deadline = (policy.recruitmentRecyclePurgeDeadline as (deletedAt: string) => string | null)("2026-08-16T00:00:00.000Z");
    const due = policy.isRecruitmentRecyclePurgeDue as (deletedAt: string, now: Date) => boolean;

    expect(deadline).toBe("2026-09-15T00:00:00.000Z");
    expect(due("2026-08-16T00:00:00.000Z", new Date("2026-09-14T23:59:59.999Z"))).toBe(false);
    expect(due("2026-08-16T00:00:00.000Z", new Date("2026-09-15T00:00:00.000Z"))).toBe(true);
  });
});
