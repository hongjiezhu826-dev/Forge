import { recognizedQualificationLevel } from "../../app/qualification/employeeRecordPicker.mjs";
import { isPLevelCode, isQualificationLevelCode, qualificationLevelFrom } from "../../app/qualification/parameters";
import type {
  QualificationEmployee,
  QualificationEntityType,
  QualificationIdp,
  QualificationLevel,
  QualificationReview,
  QualificationStandard,
  QualificationTrashItem,
  QualificationWorkspaceData,
} from "../../app/qualification/types";
import { QUALIFICATION_SHARED_WORKSPACE_KEY } from "../../lib/qualificationRoleStandard";
import { DomainError } from "../../lib/server/httpErrors";
import { LEGACY_DEMO_STANDARD_IDS, QUALIFICATION_PARAMETER_REVISION } from "../qualificationPSequence";
import { latestTimestamp } from "./shared";
import type { QualificationWorkspaceRow } from "./types";

export function hasWorkspaceShape(value: unknown): value is QualificationWorkspaceData {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const candidate = value as Partial<QualificationWorkspaceData>;
  return Array.isArray(candidate.standards)
    && Array.isArray(candidate.employees)
    && Array.isArray(candidate.reviews)
    && Array.isArray(candidate.idps)
    && (candidate.trash === undefined || Array.isArray(candidate.trash))
    && Array.isArray(candidate.audit);
}

function upgradeStandardLevels(levels: QualificationLevel[]) {
  const grouped = new Map<string, QualificationLevel>();
  for (const level of levels) {
    const code = qualificationLevelFrom(level.level);
    const jobLevels = [
      ...(Array.isArray(level.applicableJobLevels) ? level.applicableJobLevels : []),
      ...(isPLevelCode(level.level) ? [level.level] : []),
    ];
    const existing = grouped.get(code);
    if (existing) {
      existing.applicableJobLevels = [...new Set([...(existing.applicableJobLevels ?? []), ...jobLevels])];
      existing.requirements = [...existing.requirements, ...level.requirements.filter((requirement) =>
        !existing.requirements.some((candidate) => candidate.description === requirement.description && candidate.dimension === requirement.dimension))];
      continue;
    }
    grouped.set(code, {
      ...level,
      level: code,
      qualificationCode: code,
      applicableJobLevels: jobLevels.length ? [...new Set(jobLevels)] : level.applicableJobLevels,
    });
  }
  return [...grouped.values()].sort((left, right) => String(left.level).localeCompare(String(right.level)));
}

export function upgradeStandard(standard: QualificationStandard): QualificationStandard {
  return { ...standard, levels: upgradeStandardLevels(standard.levels) };
}

export function upgradeEmployee(employee: QualificationEmployee): QualificationEmployee {
  const legacyCurrentLevel = employee.currentLevel;
  const employeeRecordId = typeof employee.employeeRecordId === "string" ? employee.employeeRecordId.trim().slice(0, 160) : "";
  const qualificationHistory = (Array.isArray(employee.qualificationHistory) ? employee.qualificationHistory : [])
    .map((record) => ({ ...record, level: recognizedQualificationLevel(record.level) }))
    .sort((left, right) => String(right.decidedAt).localeCompare(String(left.decidedAt)));
  const passingRecord = qualificationHistory.find((record) => record.conclusion === "pass" && isQualificationLevelCode(record.level));
  return {
    ...employee,
    ...(employeeRecordId ? { employeeRecordId } : { employeeRecordId: undefined }),
    currentJobLevel: isPLevelCode(employee.currentJobLevel) ? employee.currentJobLevel : isPLevelCode(legacyCurrentLevel) ? legacyCurrentLevel : "",
    currentLevel: passingRecord?.level ?? "",
    targetLevel: employee.targetLevel ? qualificationLevelFrom(employee.targetLevel) : "",
    qualificationProfileStatus: passingRecord ? "verified" : "pending",
    qualificationHistory,
  };
}

function upgradeReview(review: QualificationReview): QualificationReview {
  return {
    ...review,
    targetLevel: qualificationLevelFrom(review.targetLevel),
    standardSnapshot: review.standardSnapshot ? upgradeStandard(review.standardSnapshot) : undefined,
    employeeSnapshot: review.employeeSnapshot ? upgradeEmployee(review.employeeSnapshot) : undefined,
  };
}

function upgradeIdp(idp: QualificationIdp): QualificationIdp {
  if (idp.source?.type === "talent_assessment") return idp;
  return {
    ...idp,
    targetLevel: idp.targetLevel ? qualificationLevelFrom(idp.targetLevel) : undefined,
    employeeSnapshot: idp.employeeSnapshot ? upgradeEmployee(idp.employeeSnapshot) : undefined,
    reviewSnapshot: idp.reviewSnapshot ? upgradeReview(idp.reviewSnapshot) : undefined,
  };
}

function upgradeTrash(item: QualificationTrashItem): QualificationTrashItem {
  if (item.entityType === "standard") return { ...item, snapshot: upgradeStandard(item.snapshot) };
  if (item.entityType === "employee") return { ...item, snapshot: upgradeEmployee(item.snapshot) };
  if (item.entityType === "review") return { ...item, snapshot: upgradeReview(item.snapshot) };
  return { ...item, snapshot: upgradeIdp(item.snapshot) };
}

export function upgradeWorkspace(value: QualificationWorkspaceData) {
  const parameterRevision = Number(value.parameterRevision || 0);
  const standards = parameterRevision < QUALIFICATION_PARAMETER_REVISION
    ? value.standards
        .filter((item) => !LEGACY_DEMO_STANDARD_IDS.has(item.id))
        .map(upgradeStandard)
    : value.standards.map(upgradeStandard);
  const activeIds: Record<QualificationEntityType, Set<string>> = {
    standard: new Set(standards.map((item) => item.id)),
    employee: new Set(value.employees.map((item) => item.id)),
    review: new Set(value.reviews.map((item) => item.id)),
    idp: new Set(value.idps.map((item) => item.id)),
  };
  const seenTrash = new Set<string>();
  const trash = (Array.isArray(value.trash) ? value.trash : [])
    .filter((item) => {
      const key = `${item.entityType}:${item.entityId}`;
      if (activeIds[item.entityType].has(item.entityId) || seenTrash.has(key)) return false;
      seenTrash.add(key);
      return true;
    })
    .map(upgradeTrash);
  const groupKeys = [...new Set(standards.map((item) => item.jobFamily.trim() || "未归类中心 / 部门"))];
  const requestedGroupOrder = Array.isArray(value.standardGroupOrder)
    ? value.standardGroupOrder.map((item) => String(item).trim()).filter(Boolean)
    : [];
  const standardGroupOrder = [
    ...requestedGroupOrder.filter((item, index) => requestedGroupOrder.indexOf(item) === index),
    ...groupKeys.filter((item) => !requestedGroupOrder.includes(item)),
  ];
  return {
    ...value,
    parameterRevision: QUALIFICATION_PARAMETER_REVISION,
    standardGroupOrder,
    standards,
    employees: value.employees.map(upgradeEmployee),
    reviews: value.reviews.map(upgradeReview),
    idps: value.idps.map(upgradeIdp),
    trash,
  } satisfies QualificationWorkspaceData;
}

export function parseWorkspace(row: QualificationWorkspaceRow): QualificationWorkspaceData | null {
  try {
    const parsed = JSON.parse(row.payload) as unknown;
    if (!hasWorkspaceShape(parsed)) return null;
    return upgradeWorkspace({
      ...parsed,
      trash: Array.isArray(parsed.trash) ? parsed.trash : [],
      version: Number(row.version) || 1,
    } satisfies QualificationWorkspaceData);
  } catch {
    return null;
  }
}

function emptyQualificationWorkspace(): QualificationWorkspaceData {
  return { version: 1, parameterRevision: QUALIFICATION_PARAMETER_REVISION, standardGroupOrder: [],
    standards: [], employees: [], reviews: [], idps: [], trash: [], audit: [] };
}

function mergeByNewest<T extends { id: string; updatedAt: string }>(
  workspaces: QualificationWorkspaceData[],
  pick: (workspace: QualificationWorkspaceData) => T[],
) {
  const merged = new Map<string, T>();
  for (const workspace of workspaces) {
    for (const item of pick(workspace)) {
      const current = merged.get(item.id);
      if (!current || latestTimestamp(item.updatedAt) > latestTimestamp(current.updatedAt)) {
        merged.set(item.id, item);
      }
    }
  }
  return [...merged.values()];
}

function mergeOwnerQualificationWorkspaces(
  ownerWorkspace: QualificationWorkspaceData,
  workspaceRows: QualificationWorkspaceData[],
) {
  const workspaces = [
    ownerWorkspace,
    ...workspaceRows.filter((workspace) => workspace !== ownerWorkspace),
  ];
  const ownerTombstones = new Map(
    ownerWorkspace.trash.map((item) => [`${item.entityType}:${item.entityId}`, latestTimestamp(item.deletedAt)]),
  );
  const keepVisible = <T extends { id: string; updatedAt: string }>(entityType: QualificationEntityType, items: T[]) =>
    items.filter((item) => {
      const deletedAt = ownerTombstones.get(`${entityType}:${item.id}`);
      return deletedAt === undefined || latestTimestamp(item.updatedAt) > deletedAt;
    });
  const mergeTrash = new Map<string, QualificationTrashItem>();
  for (const workspace of workspaces) {
    for (const item of workspace.trash) {
      const key = `${item.entityType}:${item.entityId}`;
      const current = mergeTrash.get(key);
      if (!current || latestTimestamp(item.deletedAt) > latestTimestamp(current.deletedAt)) {
        mergeTrash.set(key, item);
      }
    }
  }
  const standardGroupOrder = [
    ...new Set(workspaces.flatMap((workspace) => workspace.standardGroupOrder ?? [])),
  ];
  const audit = new Map<string, QualificationWorkspaceData["audit"][number]>();
  for (const workspace of workspaces) {
    for (const item of workspace.audit) {
      const current = audit.get(item.id);
      if (!current || latestTimestamp(item.createdAt) > latestTimestamp(current.createdAt)) audit.set(item.id, item);
    }
  }
  return {
    ...ownerWorkspace,
    standardGroupOrder,
    standards: keepVisible("standard", mergeByNewest(workspaces, (workspace) => workspace.standards)),
    employees: keepVisible("employee", mergeByNewest(workspaces, (workspace) => workspace.employees)),
    reviews: keepVisible("review", mergeByNewest(workspaces, (workspace) => workspace.reviews)),
    idps: keepVisible("idp", mergeByNewest(workspaces, (workspace) => workspace.idps)),
    trash: [...mergeTrash.values()],
    audit: [...audit.values()].sort((left, right) => latestTimestamp(right.createdAt) - latestTimestamp(left.createdAt)).slice(0, 1_200),
  } satisfies QualificationWorkspaceData;
}

export function readStoredWorkspace(row: QualificationWorkspaceRow) {
  const workspace = parseWorkspace(row);
  if (!workspace) throw new DomainError({code:"QUALIFICATION_WORKSPACE_UNREADABLE",status:409,
    publicMessage:"任职资格工作区暂无法读取，请联系管理员核对原记录。",reasonCode:"qualification_workspace_unreadable"});
  return workspace;
}

/** 读取历史副本以生成部门只读视图，避免创建共享工作区。 */
export function qualificationSourceFromRows(rows: QualificationWorkspaceRow[]) {
  const shared = rows.find(row => row.username === QUALIFICATION_SHARED_WORKSPACE_KEY);
  if (shared) return readStoredWorkspace(shared);
  const merged = mergeOwnerQualificationWorkspaces(emptyQualificationWorkspace(), rows.map(readStoredWorkspace));
  const workspace = mergeOwnerQualificationWorkspaces(merged, []);
  workspace.version = Math.max(0, ...rows.map(row => row.version)) + 1;
  return workspace;
}
