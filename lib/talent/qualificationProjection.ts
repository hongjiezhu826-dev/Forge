export type QualificationProjectionMaster = {
  id: string;
  qualificationEmployeeId: string;
  qualificationLevel: string;
};

export type QualificationProjectionCase = {
  id: string;
  version: number;
  employeeRecordId: string;
  qualificationEmployeeId: string;
  standardId: string;
  standardVersion: string;
  targetLevel: string;
  status: string;
  finalDecision: string;
  decidedAt: string;
  archivedAt: string;
  employeeSnapshot: unknown;
  standardSnapshot: unknown;
};

export type CurrentQualification = {
  caseId: string;
  caseVersion: number;
  level: string;
  levelName: string | null;
  sequenceCode: string | null;
  sequenceName: string | null;
  standardId: string;
  standardVersion: string;
  position: string;
  decidedAt: string;
  archived: boolean;
};

export type QualificationProjection = {
  status: "certified" | "uncertified" | "unverified";
  qualification: CurrentQualification | null;
};

function object(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown> : null;
}

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

/** Require an explicit timezone and reject calendar dates that Date.parse silently rolls forward. */
function instant(value: string): number | null {
  const parts = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,3})?(Z|[+-]\d{2}:\d{2})$/.exec(value);
  if (!parts || Number(parts[2]) > 23 || Number(parts[3]) > 59 || Number(parts[4]) > 59) return null;
  const date = new Date(`${parts[1]}T00:00:00.000Z`);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== parts[1]) return null;
  const time = Date.parse(value);
  return Number.isFinite(time) ? time : null;
}

function qualificationFromCase(master: QualificationProjectionMaster, row: QualificationProjectionCase): CurrentQualification | null {
  const employee = object(row.employeeSnapshot);
  const standard = object(row.standardSnapshot);
  if (!text(row.id) || !Number.isSafeInteger(row.version) || row.version < 1
    || row.qualificationEmployeeId !== master.qualificationEmployeeId
    || employee?.id !== row.qualificationEmployeeId || employee.employeeRecordId !== master.id
    || !text(row.standardId) || !text(row.standardVersion)
    || standard?.id !== row.standardId || standard.version !== row.standardVersion
    || !text(row.targetLevel) || row.targetLevel !== master.qualificationLevel || !Array.isArray(standard.levels)) return null;
  const levels = standard.levels.map(object).filter(level => level?.level === row.targetLevel);
  if (levels.length !== 1) return null;
  const level = levels[0]!;
  return {
    caseId: row.id,
    caseVersion: row.version,
    level: row.targetLevel,
    levelName: text(level.qualificationName) ?? text(level.title),
    sequenceCode: text(standard.sequenceCode),
    sequenceName: text(standard.sequenceName),
    standardId: row.standardId,
    standardVersion: row.standardVersion,
    position: text(standard.position) ?? text(employee.position) ?? "",
    decidedAt: row.decidedAt,
    archived: Boolean(text(row.archivedAt)),
  };
}

/** Pure provenance projection. Callers separately authorize the employee and returned source. */
export function projectCurrentQualification(
  master: QualificationProjectionMaster,
  cases: readonly QualificationProjectionCase[],
  lastResetAt: string | null,
): QualificationProjection {
  if (!text(master.qualificationLevel)) return { status: "uncertified", qualification: null };
  const unverified: QualificationProjection = { status: "unverified", qualification: null };
  if (!text(master.id) || !text(master.qualificationEmployeeId)) return unverified;
  const resetTime = lastResetAt === null ? -Infinity : instant(lastResetAt);
  if (resetTime === null) return unverified;

  let latestTime = -Infinity;
  let latest: QualificationProjectionCase[] = [];
  for (const row of cases) {
    if (row.employeeRecordId !== master.id || row.status !== "completed" || row.finalDecision !== "pass") continue;
    const decidedTime = instant(row.decidedAt);
    // An unorderable formal pass cannot safely be skipped in favor of an older matching result.
    if (decidedTime === null) return unverified;
    if (decidedTime <= resetTime || decidedTime < latestTime) continue;
    if (decidedTime > latestTime) {
      latestTime = decidedTime;
      latest = [row];
    } else latest.push(row);
  }
  if (!latest.length) return unverified;

  let qualification: CurrentQualification | null = null;
  for (const row of latest) {
    const projected = qualificationFromCase(master, row);
    if (!projected || (qualification && JSON.stringify(projected) !== JSON.stringify(qualification))) return unverified;
    qualification = projected;
  }
  return { status: "certified", qualification };
}
