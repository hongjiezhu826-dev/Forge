import {readRoleStandard} from '../../lib/qualificationRoleStandard';

function camelKey(value: string) {
  return value.replace(/_([a-z])/g, (_, letter: string) => letter.toUpperCase());
}

function parse(value: unknown, fallback: unknown = {}) {
  if (typeof value !== "string") return value ?? fallback;
  try { return JSON.parse(value) as unknown; } catch { return fallback; }
}

const JSON_COLUMNS = new Set([
  "job_profile_payload", "profile_payload", "rubric_snapshot", "evidence_payload", "ai_run_ids",
  "proposed_fields", "confirmed_fields", "input_snapshot", "output_snapshot", "channels",
  "interviewer_usernames", "before_snapshot", "after_snapshot", "metadata", "relationship_snapshot",
]);

const ARRAY_COLUMNS = new Set(["ai_run_ids", "channels"]);

export function publicRecruitmentRow(row: Record<string, unknown>) {
  const mapped: Record<string, unknown> = {};
  for (const [key, raw] of Object.entries(row)) {
    // Enterprise scope is an authenticated server context, not an editable DTO field.
    if (key === "object_key" || key === "account_group_id" || key === "identity_indexed") continue;
    if (key === 'qualification_standard_snapshot') {
      mapped.qualificationStandard = readRoleStandard(raw);
      continue;
    }
    const nextKey = camelKey(key);
    mapped[nextKey] = JSON_COLUMNS.has(key)
      ? parse(raw, ARRAY_COLUMNS.has(key) ? [] : {})
      : key === "is_primary"
        ? Boolean(Number(raw))
        : raw;
  }
  return mapped;
}
