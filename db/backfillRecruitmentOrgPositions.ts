import type { QualificationWorkspaceData } from "../app/qualification/types";
import { QUALIFICATION_SHARED_WORKSPACE_KEY } from "../lib/qualificationRoleStandard.ts";
import { normalizePositionTitle, organizationPositions, type MapPosition } from "./talentMap/positionDirectory.ts";

type OrgFields = Omit<MapPosition, "id" | "title"> & { positionId: string };
type OrgChoice = {
  centerId: string | null;
  centerName: string;
  departmentId: string | null;
  departmentName: string;
};
type OrganizationOption = {
  account_group_id: string;
  id: string;
  kind: "center" | "department" | "position";
  label: string;
  center_id: string;
  department_id: string;
  status: string;
};
type HistoricalStandard = {
  account_group_id: string;
  id: string;
  revision: number;
  position: string;
  job_family: string;
  status: string;
  center_id: string | null;
  center_name: string | null;
  department_id: string | null;
  department_name: string | null;
  positionId: string | null;
  centerId: string;
  centerName: string;
  departmentId: string;
  departmentName: string;
};
type HistoricalPosition = {
  account_group_id: string;
  id: string;
  version: number;
  title: string;
  center_id: string;
  business_unit: string;
  department_id: string;
  department: string;
};
type DirectRequisition = {
  account_group_id: string;
  id: string;
  position_id: string;
  version: number;
  org_position_id: string;
  center_id: string;
  department_id: string;
};
type Workspace = { account_group_id: string; username: string; version: number; payload: string };
type Payload = Partial<Pick<QualificationWorkspaceData, "standards" | "version">>;

const legacySharedWorkspaceKey = "__shared_qualification_workspace__";
const defaultCenter = "未归属中心";
const defaultDepartment = "通用部门";
const historicalPositions = "coalesce(p.org_position_id,'')='' AND p.deleted_at='' AND p.org_standard_unbound=0";
const scopedKey = (...parts: string[]) => JSON.stringify(parts);

export async function backfillRecruitmentOrgPositions(
  db: D1Database,
  { dryRun = true, now = new Date().toISOString() }: { dryRun?: boolean; now?: string } = {},
) {
  const stats = {
    dryRun,
    createdOrgOptions: 0,
    updatedRoleStandards: 0,
    updatedQualificationWorkspaces: 0,
    updatedRecruitmentPositions: 0,
    updatedRequisitions: 0,
  };
  const statements: D1PreparedStatement[] = [];
  function plan(counter: Exclude<keyof typeof stats, "dryRun">, sql: string, ...bindings: unknown[]) {
    stats[counter]++;
    if (!dryRun) {
      statements.push(db.prepare(sql).bind(...bindings));
      statements.push(db.prepare("SELECT json(CASE WHEN changes()=1 THEN 'true' ELSE 'RECRUITMENT_ORG_BACKFILL_CONFLICT' END)"));
    }
  }

  const [directory, standards, workspaces, positions, requisitions] = await Promise.all([
    db.prepare(`SELECT account_group_id,id,kind,label,center_id,department_id,status
      FROM forge_organization_options ORDER BY sort_order,label,id`).all<OrganizationOption>(),
    db.prepare(`SELECT s.account_group_id,s.id,s.revision,s.position,s.job_family,s.status,
      s.center_id,s.center_name,s.department_id,s.department_name,o.id positionId,o.centerId,o.centerName,o.departmentId,o.departmentName
      FROM role_standards s LEFT JOIN (${organizationPositions}) o
        ON o.account_group_id=s.account_group_id AND o.id=s.org_position_id
      ORDER BY s.updated_at DESC,s.version DESC,s.id`).all<HistoricalStandard>(),
    db.prepare(`SELECT account_group_id,username,version,payload FROM qualification_workspaces
      WHERE username IN (?,?)`).bind(QUALIFICATION_SHARED_WORKSPACE_KEY, legacySharedWorkspaceKey).all<Workspace>(),
    db.prepare(`SELECT p.account_group_id,p.id,p.version,p.title,p.center_id,p.business_unit,p.department_id,p.department
      FROM recruitment_positions p WHERE ${historicalPositions} ORDER BY p.account_group_id,p.id`).all<HistoricalPosition>(),
    db.prepare(`SELECT r.account_group_id,r.id,l.position_id,r.version,r.org_position_id,r.center_id,r.department_id
      FROM recruitment_requisitions r JOIN recruitment_position_requisitions l
        ON l.account_group_id=r.account_group_id AND l.requisition_id=r.id
      JOIN recruitment_positions p ON p.account_group_id=l.account_group_id AND p.id=l.position_id
      WHERE r.status='position_direct' AND r.deleted_at='' AND ${historicalPositions}`).all<DirectRequisition>(),
  ]);

  const directoryByParent = new Map<string, OrganizationOption[]>();
  for (const option of directory.results) {
    const key = scopedKey(option.account_group_id, option.kind, option.center_id, option.department_id);
    const siblings = directoryByParent.get(key) ?? [];
    siblings.push(option);
    directoryByParent.set(key, siblings);
  }
  function orgOption(
    group: string, kind: OrganizationOption["kind"], preferredId: string | null,
    label: string, centerId = "", departmentId = "",
  ) {
    const key = scopedKey(group, kind, centerId, departmentId);
    const siblings = directoryByParent.get(key) ?? [];
    const existing = siblings.find(option => option.status === "active" && option.id === preferredId)
      ?? siblings.find(option => option.status === "active" && normalizePositionTitle(option.label) === label);
    if (existing) return existing;
    // The directory reserves the exact label even when an administrator has disabled it.
    if (siblings.some(option => option.label === label)) return;
    const id = crypto.randomUUID();
    const option = { account_group_id: group, id, kind, label, center_id: centerId, department_id: departmentId, status: "active" };
    siblings.push(option);
    directoryByParent.set(key, siblings);
    plan("createdOrgOptions", `INSERT INTO forge_organization_options
      (id,account_group_id,kind,label,center_id,department_id,status,sort_order,created_by,created_at,updated_at)
      VALUES(?,?,?,?,?,?,'active',0,'recruitment-maintenance',?,?)`, id, group, kind, label, centerId, departmentId, now, now);
    return option;
  }
  function orgFields(group: string, choice: OrgChoice, title?: string): OrgFields {
    const centers = [[choice.centerId, choice.centerName], [null, defaultCenter]] as const;
    const departments = [[choice.departmentId, choice.departmentName], [null, defaultDepartment]] as const;
    for (const [centerId, centerName] of centers) {
      const center = orgOption(group, "center", centerId, centerName);
      if (!center) continue;
      for (const [departmentId, departmentName] of departments) {
        const department = orgOption(group, "department", departmentId, departmentName, center.id);
        if (!department) continue;
        const position = title ? orgOption(group, "position", null, title, center.id, department.id) : undefined;
        if (title && !position) continue;
        return {
          positionId: position?.id ?? "", centerId: center.id, centerName: center.label,
          departmentId: department.id, departmentName: department.label,
        };
      }
    }
    throw new Error(`No active organization path for ${group} / ${choice.centerName} / ${choice.departmentName} / ${title ?? ""}`);
  }

  const byStandard = new Map<string, OrgFields>();
  const byPublishedTitle = new Map<string, OrgFields>();
  for (const row of standards.results) {
    const group = row.account_group_id;
    const title = normalizePositionTitle(row.position);
    let fields: OrgFields;
    if (row.positionId) {
      const { positionId, centerId, centerName, departmentId, departmentName } = row;
      fields = { positionId, centerId, centerName, departmentId, departmentName };
    } else {
      if (!title) throw new Error(`Missing position title for role standard ${group} / ${row.id}`);
      const [familyCenter, familyDepartment] = row.job_family.split(/[／/]/u).map(normalizePositionTitle);
      fields = orgFields(group, {
        centerId: row.center_id,
        centerName: normalizePositionTitle(row.center_name ?? "") || familyCenter || defaultCenter,
        departmentId: row.department_id,
        departmentName: normalizePositionTitle(row.department_name ?? "") || familyDepartment || defaultDepartment,
      }, title);
      plan("updatedRoleStandards", `UPDATE role_standards SET org_position_id=?,center_id=?,center_name=?,
        department_id=?,department_name=?,revision=revision+1 WHERE account_group_id=? AND id=? AND revision=?`,
      fields.positionId, fields.centerId, fields.centerName, fields.departmentId, fields.departmentName, group, row.id, row.revision);
    }
    byStandard.set(scopedKey(group, row.id), fields);
    const titleKey = scopedKey(group, title);
    if (row.status === "published" && !byPublishedTitle.has(titleKey)) byPublishedTitle.set(titleKey, fields);
  }

  for (const row of workspaces.results) {
    const payload = JSON.parse(row.payload) as Payload;
    let changed = false;
    for (const standard of payload.standards ?? []) {
      const fields = byStandard.get(scopedKey(row.account_group_id, standard.id));
      if (fields && (Object.keys(fields) as (keyof OrgFields)[]).some(key => standard[key] !== fields[key])) {
        Object.assign(standard, fields);
        changed = true;
      }
    }
    if (changed) {
      payload.version = row.version + 1;
      plan("updatedQualificationWorkspaces", `UPDATE qualification_workspaces SET payload=?,version=version+1,updated_at=?
        WHERE account_group_id=? AND username=? AND version=?`,
      JSON.stringify(payload), now, row.account_group_id, row.username, row.version);
    }
  }

  const byRecruitingPosition = new Map<string, OrgFields>();
  for (const position of positions.results) {
    const group = position.account_group_id;
    const standard = byPublishedTitle.get(scopedKey(group, normalizePositionTitle(position.title)));
    const fields = standard ?? orgFields(group, {
      centerId: position.center_id,
      centerName: normalizePositionTitle(position.business_unit) || defaultCenter,
      departmentId: position.department_id,
      departmentName: normalizePositionTitle(position.department) || defaultDepartment,
    });
    byRecruitingPosition.set(scopedKey(group, position.id), fields);
    plan("updatedRecruitmentPositions", `UPDATE recruitment_positions AS p SET org_position_id=?,org_standard_unbound=?,
      center_id=?,department_id=?,version=version+1,updated_at=?
      WHERE account_group_id=? AND id=? AND version=? AND ${historicalPositions}`,
    fields.positionId, Number(!standard), fields.centerId, fields.departmentId, now, group, position.id, position.version);
  }
  for (const row of requisitions.results) {
    const fields = byRecruitingPosition.get(scopedKey(row.account_group_id, row.position_id));
    if (fields && (row.org_position_id !== fields.positionId || row.center_id !== fields.centerId || row.department_id !== fields.departmentId)) {
      plan("updatedRequisitions", `UPDATE recruitment_requisitions SET org_position_id=?,center_id=?,department_id=?,
        version=version+1,updated_at=? WHERE account_group_id=? AND id=? AND version=? AND status='position_direct' AND deleted_at=''`,
      fields.positionId, fields.centerId, fields.departmentId, now, row.account_group_id, row.id, row.version);
    }
  }

  if (statements.length) await db.batch(statements);
  return stats;
}
