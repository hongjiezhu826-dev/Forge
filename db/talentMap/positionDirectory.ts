export function normalizePositionTitle(value: string): string {
  return value.normalize("NFKC").trim().replace(/\s+/gu, " ");
}

export const directoryFrom = `FROM forge_organization_options p
  JOIN forge_organization_options c ON c.account_group_id=p.account_group_id AND c.id=p.center_id AND c.kind='center' AND c.status='active'
  JOIN forge_organization_options d ON d.account_group_id=p.account_group_id AND d.id=p.department_id AND d.center_id=c.id AND d.kind='department' AND d.status='active'`;

export const organizationPositions = `SELECT p.account_group_id,p.id,p.label title,c.id centerId,d.id departmentId,
  c.label centerName,d.label departmentName ${directoryFrom} WHERE p.kind='position' AND p.status='active'`;

// A recruiting-only position lives in the sourcing map without creating a company directory entry.
export const jobPrefix = "recruitment:";
export const recruitingPositions = `SELECT j.account_group_id,'${jobPrefix}'||j.id id,j.id jobId,j.title,j.status,j.deleted_at,j.version,
  j.org_position_id orgPositionId,j.org_standard_unbound orgStandardUnbound,
  coalesce(c.id,'recruitment-center:'||j.business_unit) centerId,
  coalesce(d.id,'recruitment-department:'||json_array(j.business_unit,j.department)) departmentId,
  j.business_unit centerName,j.department departmentName
  FROM recruitment_positions j
  LEFT JOIN forge_organization_options c ON c.account_group_id=j.account_group_id AND c.kind='center'
    AND c.center_id='' AND c.department_id='' AND c.status='active' AND c.label=j.business_unit
  LEFT JOIN forge_organization_options d ON d.account_group_id=j.account_group_id AND d.kind='department'
    AND d.center_id=c.id AND d.department_id='' AND d.status='active' AND d.label=j.department`;

export const mapPositions = `(
  SELECT o.*,NULL sourceJobId FROM (${organizationPositions}) o
  UNION ALL SELECT j.account_group_id,j.id,j.title,j.centerId,j.departmentId,j.centerName,j.departmentName,j.jobId FROM (${recruitingPositions}) j
  UNION ALL SELECT r.account_group_id,r.org_position_id,r.title,r.center_id,r.department_id,r.center_name,r.department_name,
    substr(r.org_position_id,${jobPrefix.length+1}) FROM tm_roles r
    WHERE r.org_position_id LIKE '${jobPrefix}%' AND NOT EXISTS(SELECT 1 FROM recruitment_positions j
      WHERE j.account_group_id=r.account_group_id AND j.id=substr(r.org_position_id,${jobPrefix.length+1})))`;

export type MapPosition = {
  id:string; title:string; centerId:string; departmentId:string; centerName:string; departmentName:string;
};
