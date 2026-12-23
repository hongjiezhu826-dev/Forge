import type { TenantScope } from "../accountGroupTypes";
import { activeLeadCompany } from "./sourcingRecordEvents";
import { canAccessApplication, canExecuteApplication, resolveRecruitmentScope, type RecruitmentTarget } from "../recruitment/policy";

export type SourcingTransfer = {
  leadId: string;
  positionId: string;
  applicationId: string;
  title: string;
  stage: string;
  canScheduleFirst: boolean;
  interviewId: string;
};

export async function readSourcingTransfers(db: D1Database, scope: TenantScope, roleId: string, selected?: {leadId:string; positionId:string}) {
  const query = db.prepare(`SELECT t.lead_id leadId,t.position_id positionId,t.application_id applicationId,p.title,a.current_stage stage,
    r.id,r.business_unit businessUnit,r.department,r.created_by createdBy,r.hrbp_username hrbpUsername,r.status,
    coalesce((SELECT i.id FROM recruitment_interviews i WHERE i.account_group_id=a.account_group_id AND i.application_id=a.id
      AND i.status<>'cancelled' ORDER BY i.round_number DESC,i.scheduled_at DESC,i.id LIMIT 1),'') interviewId,
    (a.status='active' AND a.current_stage IN ('screening','interview') AND p.status='active' AND p.deleted_at='' AND l.contact='allowed'
      AND NOT EXISTS(SELECT 1 FROM recruitment_candidate_archives x WHERE x.account_group_id=a.account_group_id AND x.application_id=a.id AND x.status='active')
      AND NOT EXISTS(SELECT 1 FROM recruitment_offer_deliveries o WHERE o.account_group_id=a.account_group_id AND o.application_id=a.id)) schedulable
    FROM tm_transfers t JOIN tm_leads l ON l.account_group_id=t.account_group_id AND l.id=t.lead_id AND l.archived=0 AND ${activeLeadCompany}
    JOIN recruitment_candidates c ON c.account_group_id=l.account_group_id AND c.id=l.candidate_id AND c.deleted_at=''
    JOIN recruitment_applications a ON a.account_group_id=t.account_group_id AND a.id=t.application_id AND a.candidate_id=c.id AND a.deleted_at=''
    JOIN recruitment_requisitions r ON r.account_group_id=a.account_group_id AND r.id=a.requisition_id AND r.deleted_at=''
    JOIN recruitment_position_requisitions m ON m.account_group_id=r.account_group_id AND m.requisition_id=r.id AND m.position_id=t.position_id
    JOIN recruitment_positions p ON p.account_group_id=m.account_group_id AND p.id=m.position_id
    WHERE l.account_group_id=? AND l.role_id=? ${selected ? 'AND l.id=? AND t.position_id=?' : ''} ORDER BY t.created_at DESC,t.position_id`);
  const { results } = await query.bind(scope.accountGroupId,roleId,...(selected ? [selected.leadId,selected.positionId] : []))
    .all<Omit<SourcingTransfer,'canScheduleFirst'> & RecruitmentTarget & {schedulable:number}>();
  if (!results.length) return [];
  const permissions = await resolveRecruitmentScope(db,{accountGroup:scope,userId:scope.actorUserId,username:scope.actorUsername,role:scope.effectiveRole});
  return results.flatMap(({leadId,positionId,applicationId,title,stage,interviewId,schedulable,...requisition}): SourcingTransfer[] => {
    const application = {id:applicationId,requisition};
    if (!canAccessApplication(permissions,application)) return [];
    const canScheduleFirst = Boolean(schedulable && !interviewId && !permissions.readOnly && canExecuteApplication(permissions,application));
    return [{leadId,positionId,applicationId,title,stage,interviewId,canScheduleFirst}];
  });
}
