import { prepareGroupSummaryRefresh } from "../userSummaryInvalidation";
import { directoryGeneration, freshDirectoryGeneration } from '../core/feishuDirectorySql';
import { DomainError } from "../../lib/server/httpErrors";
import { parseProbationRecord, serializeProbationRecord } from "../../lib/validation/runtimeSchemas";
import { prepareSyncedLineManager } from "../probationOrgIdentity";
import { tenantTransactionCheck, tenantRequireChanges } from "../tenantTransactions";
import { activePeople } from "./access";
import { trustedRecipient,recipientSourceArgs } from "./goalDelivery";
import { rosterDirectory } from "./rosterDirectory";

/** 仅修正尚未处理且由员工本人飞书 HR 应用身份占用的主管分配。 */
export async function repairUnstartedLineManagers(db:D1Database, group:string) {
  const apps=rosterDirectory({accountGroupId:group}).apps;
  if (!apps) return;
  const candidates=await db.prepare(`SELECT c.id,c.revision,c.employee_id,c.manager_id,c.record_json FROM probation_cases c
    JOIN feishu_bindings f ON f.account_group_id=c.account_group_id AND f.user_id=c.manager_id AND f.app_id=?
    JOIN account_groups g ON g.id=c.account_group_id AND g.status='active'
    WHERE c.account_group_id=? AND c.employee_user_id='' AND c.deleted_at IS NULL AND c.stage='goals'
      AND json_array_length(c.record_json,'$.versions')=0 AND json_type(c.record_json,'$.review') IS NOT 'object'
      AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs j WHERE j.target_group_id=c.account_group_id)`)
    .bind(apps.hrApp,group).all<{id:string;revision:number;employee_id:string;manager_id:string;record_json:string}>();
  for (const row of candidates.results) {
    const lineage=`WITH source AS (${trustedRecipient}), self AS (
      SELECT p.id,p.leader_id,p.account_group_id,p.observed_at FROM source r JOIN probation_org_people p ON
        p.account_group_id=r.account_group_id AND p.hr_app=r.hr_app AND p.web_app=r.web_app AND p.tenant_key=r.tenant_key
        AND p.hr_open_id=r.hr_open_id AND p.union_id=r.union_id JOIN probation_org_state s ON ${directoryGeneration}
        AND ${freshDirectoryGeneration}
      JOIN feishu_bindings f ON f.account_group_id=r.account_group_id AND f.app_id=r.hr_app AND f.tenant_key=r.tenant_key
        AND f.open_id=r.hr_open_id AND f.verified_binding_id=f.id AND f.verified_union_id=r.union_id AND f.enabled=1 AND f.user_id=?
    ) SELECT lead.id FROM self JOIN probation_org_people lead ON lead.account_group_id=self.account_group_id AND lead.id=self.leader_id
      AND lead.observed_at=self.observed_at JOIN source r ON lead.hr_app=r.hr_app AND lead.web_app=r.web_app AND lead.tenant_key=r.tenant_key
      WHERE (SELECT count(*) FROM self)=1 AND lead.id<>self.id AND lead.union_id<>'' AND lead.union_id<>r.union_id
        AND lead.hr_open_id<>'' AND lead.hr_open_id<>r.hr_open_id`;
    const proof=[...recipientSourceArgs(group,row.employee_id,apps),row.manager_id];
    const leaders=await db.prepare(lineage).bind(...proof).all<{id:string}>();
    if(leaders.results.length!==1) continue;
    const leader=leaders.results[0].id;
    try {
      const plan=await prepareSyncedLineManager(db,group,apps,leader);
      const record = parseProbationRecord(row.record_json);
      if (plan.person.id===row.manager_id || plan.person.id===record.hr.id) continue;
      const at=new Date().toISOString();
      record.manager=plan.person;
      record.managerAssignment="case";
      record.revision++;
      record.updatedAt=at;
      record.events.push({id:crypto.randomUUID(),action:"directory-manager",actor:{id:"service:probation-directory-sync",name:"飞书通讯录同步"},
        at,version:null,note:"原经办账号对应员工本人，已按核实的飞书直属关系更正为"+plan.person.name+"。"});
      await db.batch([
        prepareGroupSummaryRefresh(db,group),
        tenantTransactionCheck(db,`EXISTS(SELECT 1 FROM account_groups g WHERE g.id=? AND g.status='active'
          AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs j WHERE j.target_group_id=g.id))
          AND EXISTS(SELECT 1 FROM (${lineage}) WHERE id=?)`,group,...proof,leader),
        ...plan.statements,
        tenantTransactionCheck(db,`EXISTS(SELECT 1 FROM (${activePeople}) WHERE account_group_id=? AND id=? AND can_manage_case)`,group,plan.person.id),
        db.prepare(`UPDATE probation_cases SET manager_id=?,revision=?,record_json=? WHERE account_group_id=? AND id=?
          AND revision=? AND manager_id=? AND deleted_at IS NULL AND employee_user_id='' AND stage='goals'
          AND json_array_length(record_json,'$.versions')=0`)
          .bind(plan.person.id,record.revision,serializeProbationRecord(record),group,row.id,row.revision,row.manager_id),
        tenantRequireChanges(db),
        db.prepare("DELETE FROM probation_tasks WHERE account_group_id=? AND case_id=? AND task_key='goals' AND assignee_id=?")
          .bind(group,row.id,row.manager_id),
        db.prepare(`UPDATE probation_bot_deliveries SET active=0,status=CASE WHEN status IN ('pending','sending') THEN
          CASE WHEN first_send_at>0 THEN 'uncertain' ELSE 'cancelled' END ELSE status END,lease_token='',lease_until=0
          WHERE account_group_id=? AND case_id=? AND task_key='goals' AND assignee_id=? AND active=1`).bind(group,row.id,row.manager_id),
      ]);
    } catch(error) {
      // 并发分配、通讯录过期或身份冲突时保留当前个案，交由 HR 复核。
      if (!(error instanceof DomainError && error.status===409) && !(error instanceof Error && /malformed JSON|UNIQUE constraint failed/i.test(error.message))) throw error;
    }
  }
}
