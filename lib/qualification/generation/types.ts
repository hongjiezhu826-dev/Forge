import type { QualificationEmployee, QualificationIdp, QualificationReview, QualificationStandard } from "../../../app/qualification/types";
import type { AiProviderOutputKind } from "../../../features/ai/surfaceHandlers";
import type { QualificationGenerationAction } from "../../validation/runtimeSchemas";

export type GenerateAction = QualificationGenerationAction;
export type GeneratedResult = QualificationStandard | QualificationEmployee | QualificationReview | QualificationIdp;
export type QualificationGenerationSource = "provider" | "rules-fallback";

export const OUTPUT_KIND_BY_ACTION = {
  standard: "qualification-standard",
  profile: "qualification-profile",
  review: "qualification-review",
  idp: "qualification-idp",
} as const satisfies Record<GenerateAction, AiProviderOutputKind>;

export function isGenerateAction(value: string): value is GenerateAction {
  return Object.hasOwn(OUTPUT_KIND_BY_ACTION, value);
}
