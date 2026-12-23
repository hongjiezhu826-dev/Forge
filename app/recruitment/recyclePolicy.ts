/** Recycled recruitment records remain recoverable for 30 full days. */
export const RECRUITMENT_RECYCLE_RETENTION_DAYS = 30;
const RECRUITMENT_RECYCLE_RETENTION_MS = RECRUITMENT_RECYCLE_RETENTION_DAYS * 24 * 60 * 60 * 1000;

export function recruitmentRecyclePurgeDeadline(deletedAt: unknown): string | null {
  const deletedAtMs = Date.parse(String(deletedAt ?? ""));
  return Number.isFinite(deletedAtMs)
    ? new Date(deletedAtMs + RECRUITMENT_RECYCLE_RETENTION_MS).toISOString()
    : null;
}

export function isRecruitmentRecyclePurgeDue(deletedAt: unknown, referenceAt = new Date()) {
  const deadline = recruitmentRecyclePurgeDeadline(deletedAt);
  return Boolean(deadline && referenceAt.getTime() >= Date.parse(deadline));
}
