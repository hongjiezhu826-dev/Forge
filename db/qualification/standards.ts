import { revalidateTenantScope } from "../../app/auth/accountGroupContext";
import { hasQualificationOwnerAuthority } from "../../app/qualification/accessPolicy";
import { isQualificationLevelCode } from "../../app/qualification/parameters";
import { isQualificationCriterionCategory } from "../../app/qualification/standardCriteria";
import type { AuditEntry, QualificationLevel, QualificationStandard, QualificationWorkspaceData } from "../../app/qualification/types";
import { expectedHttpError } from "../../lib/server/httpErrors";
import type { TenantScope } from "../accountGroupTypes";
import { qualificationMaterialReferenceChecks, qualificationReferenceKeys } from "../qualificationFiles";
import { P_SEQUENCE_STANDARD_ID } from "../qualificationPSequence";
import { standardWriteStatements } from "../roleStandardStorage";
import { ensureOrgPosition } from "../orgPositionBridge";
import { runTenantTransaction, tenantRequireChanges, tenantTransactionCheck } from "../tenantTransactions";
import { upgradeWorkspace } from "./legacyCompat";
import { scopedDatabase } from "./shared";
import type { PublishedProfessionalQualificationSource, QualificationSession, QualificationWorkspaceRow } from "./types";
import { getOwnerQualificationWorkspace, getQualificationWorkspace } from "./workspace";

const PROFESSIONAL_QUALIFICATION_NAMES = new Map([
  ["L1", "学徒/基础"],
  ["L2", "高级"],
  ["L3", "专业"],
  ["L4", "精深"],
  ["L5", "专家"],
]);

function validatedPublishedProfessionalStandard(value: unknown, rowUpdatedAt: string) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const standard = value as Partial<QualificationStandard>;
  const version = typeof standard.version === "string" ? standard.version.normalize("NFKC").trim() : "";
  if (
    standard.id !== P_SEQUENCE_STANDARD_ID
    || standard.status !== "published"
    || !version
    || version.length > 120
    || !Array.isArray(standard.levels)
    || standard.levels.length !== PROFESSIONAL_QUALIFICATION_NAMES.size
  ) {
    return null;
  }
  const seen = new Set<string>();
  for (const level of standard.levels) {
    if (!level || typeof level !== "object" || Array.isArray(level)) return null;
    const code = String(level.qualificationCode ?? level.level ?? "").normalize("NFKC").trim();
    const name = String(level.qualificationName ?? level.title ?? "").normalize("NFKC").trim();
    if (seen.has(code) || PROFESSIONAL_QUALIFICATION_NAMES.get(code) !== name) return null;
    seen.add(code);
  }
  if ([...PROFESSIONAL_QUALIFICATION_NAMES.keys()].some((code) => !seen.has(code))) return null;
  return {
    ...standard as QualificationStandard,
    version,
    updatedAt: rowUpdatedAt,
  };
}

export async function readPublishedProfessionalQualificationSource(
  database: D1Database,
  scope: TenantScope,
): Promise<PublishedProfessionalQualificationSource | null> {
  await revalidateTenantScope(database, scope);
  const rows = await database.prepare(`SELECT username,payload,version,updated_at
    FROM qualification_workspaces WHERE account_group_id=? ORDER BY updated_at DESC,version DESC,username ASC`)
    .bind(scope.accountGroupId).all<QualificationWorkspaceRow>();
  for (const row of rows.results ?? []) {
    if (!row.username || !Number.isSafeInteger(row.version) || row.version < 1 || !Number.isFinite(Date.parse(row.updated_at))) {
      continue;
    }
    try {
      const payload = JSON.parse(row.payload) as { standards?: unknown };
      if (!Array.isArray(payload.standards)) continue;
      const declared = payload.standards.filter((value) => {
        if (!value || typeof value !== "object" || Array.isArray(value)) return false;
        const standard = value as Partial<QualificationStandard>;
        return standard.id === P_SEQUENCE_STANDARD_ID && standard.status === "published";
      });
      if (!declared.length) continue;
      if (declared.length !== 1) return null;
      const standard = validatedPublishedProfessionalStandard(declared[0], row.updated_at);
      if (!standard) return null;
      return {
        standard: structuredClone(standard),
        standardPayload: JSON.stringify(declared[0]),
        workspaceUsername: row.username,
        workspaceVersion: row.version,
        workspaceUpdatedAt: row.updated_at,
      };
    } catch {
      // 无法解析的工作区不能作为已发布标准的来源。
    }
  }
  return null;
}

export async function readPublishedProfessionalQualificationStandard(
  database: D1Database,
  scope: TenantScope,
): Promise<QualificationStandard | null> {
  return (await readPublishedProfessionalQualificationSource(database, scope))?.standard ?? null;
}

type HrbpQualificationStandardActor = QualificationSession;

function qualificationStandardText(value: unknown, maximum: number) {
  return typeof value === "string" ? value.trim().slice(0, maximum) : "";
}

function qualificationStandardRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

function qualificationStandardLevels(value: unknown): QualificationLevel[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  return value.slice(0, 5).flatMap((rawLevel) => {
    const level = qualificationStandardRecord(rawLevel);
    const code = qualificationStandardText(level.level, 8).toUpperCase();
    if (!isQualificationLevelCode(code) || seen.has(code)) return [];
    seen.add(code);
    const requirements = Array.isArray(level.requirements)
      ? level.requirements.slice(0, 24).flatMap((rawRequirement) => {
          const requirement = qualificationStandardRecord(rawRequirement);
          const category = qualificationStandardText(requirement.category, 40);
          const dimension = qualificationStandardText(requirement.dimension, 160);
          const description = qualificationStandardText(requirement.description, 4_000);
          if (!isQualificationCriterionCategory(category)) throw expectedHttpError("invalid_request");
          if (!dimension || !description) return [];
          return [{
            id: `REQ-${crypto.randomUUID()}`,
            category,
            groupCode: qualificationStandardText(requirement.groupCode, 120),
            dimension,
            code: qualificationStandardText(requirement.code, 160),
            name: category === "key-capability" ? qualificationStandardText(requirement.name, 240) : undefined,
            description,
          }];
        })
      : [];
    if (!requirements.length) return [];
    return [{
      level: code,
      qualificationCode: code,
      summary: qualificationStandardText(level.summary, 2_000),
      requirements,
    }];
  });
}

function qualificationStandardMatchesPosition(
  standard: QualificationStandard,
  position: {
    centerId: string;
    centerName: string;
    departmentId: string;
    departmentName: string;
    positionId: string;
    positionName: string;
  },
) {
  const hasStableOrganizationIds = Boolean(
    standard.centerId || standard.departmentId || standard.positionId,
  );
  if (hasStableOrganizationIds) {
    if (standard.centerId !== position.centerId || standard.departmentId !== position.departmentId) {
      return false;
    }
    if (standard.positionId && position.positionId) {
      return standard.positionId === position.positionId;
    }
    return standard.position === position.positionName;
  }
  return standard.jobFamily === `${position.centerName} / ${position.departmentName}`
    && standard.position === position.positionName;
}

function nextQualificationStandardVersion(
  base: QualificationStandard,
  standards: QualificationStandard[],
  position: Parameters<typeof qualificationStandardMatchesPosition>[1],
) {
  const match = /^V(\d+)\.(\d+)$/i.exec(base.version.trim());
  const major = Number(match?.[1] ?? 1);
  const baseMinor = Number(match?.[2] ?? 0);
  const maximumMinor = standards.reduce((maximum, standard) => {
    if (!qualificationStandardMatchesPosition(standard, position)) return maximum;
    const candidate = /^V(\d+)\.(\d+)$/i.exec(standard.version.trim());
    if (!candidate || Number(candidate[1]) !== major) return maximum;
    return Math.max(maximum, Number(candidate[2]));
  }, baseMinor);
  return `V${major}.${maximumMinor + 1}`;
}

export async function createHrbpQualificationStandard(
  actor: HrbpQualificationStandardActor,
  input: unknown,
) {
  if (!hasQualificationOwnerAuthority(actor.role)) throw expectedHttpError("access_denied");
  const value = qualificationStandardRecord(input);
  const centerId = qualificationStandardText(value.centerId, 80);
  const departmentId = qualificationStandardText(value.departmentId, 80);
  let positionId = qualificationStandardText(value.positionId, 80);
  const requestedPosition = qualificationStandardText(value.position, 160);
  const levels = qualificationStandardLevels(value.levels);
  if (!centerId || !departmentId || (!positionId && !requestedPosition) || !levels.length) {
    throw expectedHttpError("invalid_request");
  }

  const { database, scope, key } = await scopedDatabase(actor);
  const current = await getQualificationWorkspace(actor);
  const organization = await database.prepare(`SELECT c.label AS center_name,d.label AS department_name,p.id AS position_id,p.label AS position_name
    FROM forge_organization_options c
    JOIN forge_organization_options d ON d.account_group_id=c.account_group_id AND d.id=? AND d.kind='department' AND d.status='active' AND d.center_id=c.id
    LEFT JOIN forge_organization_options p ON p.account_group_id=c.account_group_id AND p.id=? AND p.kind='position' AND p.status='active' AND p.center_id=c.id AND p.department_id=d.id
    WHERE c.account_group_id=? AND c.id=? AND c.kind='center' AND c.status='active' LIMIT 1`)
    .bind(departmentId, positionId, scope.accountGroupId, centerId).first<Record<string, unknown>>();
  if (!organization) throw expectedHttpError("access_denied");
  const canonicalPositionName = String(organization.position_name ?? "");
  if (!canonicalPositionName && !requestedPosition) throw expectedHttpError("access_denied");
  if (canonicalPositionName && requestedPosition && requestedPosition !== canonicalPositionName) {
    throw expectedHttpError("invalid_request");
  }

  const updatedAt = new Date().toISOString();
  const centerName = String(organization.center_name ?? "");
  const departmentName = String(organization.department_name ?? "");
  const position = requestedPosition || canonicalPositionName;
  if (!canonicalPositionName) {
    positionId = (await ensureOrgPosition(database, scope, {
      title: position, centerId, centerName, departmentId, departmentName,
    }, updatedAt)).orgPositionId;
  }
  const canonicalPosition = {
    centerId,
    centerName,
    departmentId,
    departmentName,
    positionId,
    positionName: position,
  };
  const baseStandardId = qualificationStandardText(value.baseStandardId, 120);
  const mergedWorkspace = baseStandardId
    ? await getOwnerQualificationWorkspace(actor)
    : current;
  const baseStandard = baseStandardId
    ? mergedWorkspace.standards.find((candidate) => candidate.id === baseStandardId)
    : undefined;
  if (baseStandardId && (
    !baseStandard
    || baseStandard.status !== "published"
    || !qualificationStandardMatchesPosition(baseStandard, canonicalPosition)
  )) {
    throw expectedHttpError("access_denied");
  }
  const requestedSourceNote = qualificationStandardText(value.sourceNote, 1_200);
  const version = baseStandard
    ? nextQualificationStandardVersion(baseStandard, mergedWorkspace.standards, canonicalPosition)
    : "V1.0";
  const standard: QualificationStandard = {
    id: `STD-${crypto.randomUUID()}`,
    ownerName: qualificationStandardText(value.ownerName, 160) || baseStandard?.ownerName,
    centerId,
    centerName,
    departmentId,
    departmentName,
    positionId,
    jobFamily: `${centerName} / ${departmentName}`,
    position,
    sequenceCode: "P",
    sequenceName: "专业序列",
    sourceName: baseStandard
      ? `基于 ${baseStandard.version} 创建新版本`
      : qualificationStandardText(value.sourceName, 160) || "手工录入",
    sourceNote: baseStandard
      ? `基于已发布标准 ${baseStandard.id}（${baseStandard.version}）创建草稿版本。${requestedSourceNote ? ` ${requestedSourceNote}` : ""}`.slice(0, 1_200)
      : requestedSourceNote,
    version,
    status: "draft",
    levels,
    attachments: baseStandard ? structuredClone(baseStandard.attachments) : [],
    updatedAt,
  };
  const audit: AuditEntry = {
    id: `AUD-${crypto.randomUUID()}`,
    actor: scope.actorUsername,
    action: baseStandard
      ? "create_hrbp_qualification_standard_version"
      : "create_hrbp_qualification_standard_draft",
    entityType: "standard",
    entityId: standard.id,
    detail: baseStandard
      ? `基于已发布标准 ${baseStandard.version} 新建 ${version} 草稿：${centerName} / ${departmentName} / ${position}`
      : `新建岗位任职资格标准草稿：${centerName} / ${departmentName} / ${position}`,
    createdAt: updatedAt,
  };
  const next: QualificationWorkspaceData = upgradeWorkspace({
    ...current,
    version: current.version + 1,
    standards: [standard, ...current.standards],
    audit: [audit, ...current.audit].slice(0, 1_200),
  });
  const payload = JSON.stringify(next);
  if (payload.length > 2_000_000) throw expectedHttpError("payload_too_large");
  await runTenantTransaction(database, scope, [database.prepare(`UPDATE qualification_workspaces SET payload=?,version=?,updated_at=?
    WHERE account_group_id=? AND username=? AND version=?`).bind(payload,next.version,updatedAt,scope.accountGroupId,key,current.version), tenantRequireChanges(database),
    ...standardWriteStatements(database,scope.accountGroupId,[standard])],
    { checks: [ ...qualificationMaterialReferenceChecks(database,scope,qualificationReferenceKeys(next)),
      tenantTransactionCheck(database, `EXISTS(SELECT 1 FROM forge_organization_options c JOIN forge_organization_options d
        ON d.account_group_id=c.account_group_id AND d.center_id=c.id AND d.id=? AND d.kind='department' AND d.status='active'
        WHERE c.account_group_id=? AND c.id=? AND c.kind='center' AND c.status='active' AND (?='' OR EXISTS(
          SELECT 1 FROM forge_organization_options p WHERE p.account_group_id=c.account_group_id AND p.id=? AND p.kind='position'
            AND p.center_id=c.id AND p.department_id=d.id AND p.status='active')))`,departmentId,scope.accountGroupId,centerId,positionId,positionId) ] });
  return standard;
}
