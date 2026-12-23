import type { QualificationIdp } from "./types";
import {readIdpSource,validIdpGoals} from '../../lib/idp/planValidation';

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

export function validIdpPayload(value: unknown): value is QualificationIdp {
  const candidate = record(value);
  return typeof candidate.id === "string" && Boolean(candidate.id.trim())
    && typeof candidate.employeeId === "string" && Boolean(candidate.employeeId.trim())
    && typeof candidate.startDate === "string" && Boolean(candidate.startDate.trim())
    && typeof candidate.endDate === "string" && Boolean(candidate.endDate.trim())
    && readIdpSource(candidate)!==null && validIdpGoals(candidate.actions);
}
