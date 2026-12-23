import { describe, expect, it } from "vitest";

import {
  canArchiveQualificationReviewCase,
  canCancelQualificationReviewCase,
} from "../../db/qualificationReviewPolicy.mjs";

describe("qualification review case cancellation policy", () => {
  it.each([
    ["owner", "awaiting_ai_pre_review", true],
    ["hrbp", "awaiting_ai_pre_review", true],
    ["owner", "awaiting_distribution", true],
    ["hrbp", "awaiting_distribution", true],
    ["owner", "in_review", true],
    ["owner", "ready_for_synthesis", true],
    ["hrbp", "in_review", true],
    ["hrbp", "ready_for_synthesis", true],
    ["owner", "recommended", false],
    ["owner", "cancelled", false],
    ["department_manager", "awaiting_distribution", false],
    ["department_manager", "awaiting_ai_pre_review", false],
  ])("allows role %s to cancel status %s: %s", (role, status, expected) => {
    expect(canCancelQualificationReviewCase(role, status)).toBe(expected);
  });

  it.each([
    ["owner", "recommended", true],
    ["hrbp", "recommended", true],
    ["owner", "completed", true],
    ["hrbp", "rejected", true],
    ["owner", "in_review", false],
    ["department_manager", "completed", false],
    ["owner", "cancelled", false],
  ])("allows role %s to archive status %s: %s", (role, status, expected) => {
    expect(canArchiveQualificationReviewCase(role, status)).toBe(expected);
  });
});
