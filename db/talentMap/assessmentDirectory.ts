import { ASSESSMENT_PATH, ASSESSMENT_SOURCE, DIRECTORY_ASSESSMENT_PREFIX, TALENT_ASSESSMENT_PATH } from "../../lib/operations/workItemPolicy";
import { feishuConfig, FeishuError, type FeishuCard, type FeishuConfig } from "../../lib/server/feishuClient";
import type { TenantScope } from "../accountGroupTypes";
import { directoryGeneration, freshDirectoryGeneration } from "../core/feishuDirectorySql";
import { canonicalEmployeeRows } from "../employee/canonicalDirectory";
import { notMutedFeishuUserSql } from "../feishuNotificationMute";
import { activePeople } from "../probation/access";
import { rosterDirectory } from "../probation/rosterDirectory";
import { liveOrgBinding } from "../probation/rosterReferences";

export function assessmentApps(group:string) {
  const {apps} = rosterDirectory({accountGroupId:group});
  const web = feishuConfig();
  return [group,apps?.hrApp ?? null,web?.appId ?? null,web?.tenantKey ?? null];
}

// Match both applications by the verified Union ID. A partial claim is enough to
// flag a conflict, never enough to authorize a user or override their preferences.
const contacts = `SELECT p.account_group_id,m.employee_id,m.source_id,p.id person_id,p.union_id,p.tenant_user_id,
  json_object('sourceKey',m.source_key,'sourceId',m.source_id,'hrApp',p.hr_app,'webApp',p.web_app,
    'tenant',p.tenant_key,'hrOpenId',p.hr_open_id,'unionId',p.union_id,'tenantUserId',p.tenant_user_id) identity_json,
  f.user_id,f.id binding_id,u.username,f.enabled,
  (count(*)=1 AND p.staff_status IN ('employed','unknown')
    AND p.union_id GLOB 'on_?*' AND length(p.union_id)<=123 AND p.union_id NOT GLOB '*[^A-Za-z0-9_-]*'
    AND (f.id IS NULL OR (f.account_group_id=p.account_group_id AND f.tenant_key=p.tenant_key
      AND f.app_id IN (p.hr_app,p.web_app) AND (f.app_id<>p.hr_app OR f.open_id=p.hr_open_id)
      AND f.verified_binding_id=f.id AND f.verified_union_id=p.union_id
      AND (p.tenant_user_id='' OR f.verified_user_id IN ('',p.tenant_user_id))
      AND u.status='active' AND (u.platform_role='platform_owner' OR (a.status='active' AND a.role<>'visitor'))
      AND NOT EXISTS(SELECT 1 FROM forge_credential_reset_requirements r WHERE r.user_id=u.id AND r.resolved_at='')
      AND NOT EXISTS(SELECT 1 FROM employee_account_bindings other WHERE other.account_group_id=p.account_group_id
        AND other.user_id=f.user_id AND other.employee_id<>m.employee_id)))
    AND NOT EXISTS(SELECT 1 FROM probation_org_accounts a WHERE
      ((a.account_group_id=p.account_group_id AND a.person_id=p.id)
        OR (a.web_app=p.web_app AND a.tenant_key=p.tenant_key AND a.union_id=p.union_id))
      AND (a.account_group_id<>p.account_group_id OR a.person_id<>p.id OR a.user_id IS NOT f.user_id
        OR a.hr_app<>p.hr_app OR a.web_app<>p.web_app OR a.hr_open_id<>p.hr_open_id OR a.union_id<>p.union_id
        OR NOT EXISTS(SELECT 1 FROM feishu_bindings f WHERE ${liveOrgBinding})))
    AND NOT EXISTS(SELECT 1 FROM probation_bot_bindings old WHERE old.app_id=p.hr_app AND old.open_id=p.hr_open_id
      AND (old.account_group_id<>p.account_group_id OR old.tenant_key<>p.tenant_key OR old.user_id IS NOT f.user_id))
  ) valid
  FROM runtime x JOIN probation_org_state s ON s.account_group_id=x.g AND s.hr_app=x.hr AND s.web_app=x.web
    AND s.tenant_key=x.tenant AND s.hr_app<>s.web_app AND s.staff_observed_at=s.observed_at AND ${freshDirectoryGeneration}
  JOIN probation_org_people p ON ${directoryGeneration}
  JOIN employee_archive_roster_sources r ON r.account_group_id=p.account_group_id AND r.enabled=1
  JOIN employee_archive_roster_members m ON m.account_group_id=r.account_group_id AND m.source_key=r.source_key
    AND m.source_id=p.archive_source_id AND m.in_scope=1
  LEFT JOIN feishu_bindings f ON (f.account_group_id=p.account_group_id OR f.app_id IN (p.hr_app,p.web_app))
    AND ((p.union_id<>'' AND f.verified_union_id=p.union_id)
      OR (p.tenant_user_id<>'' AND f.tenant_key=p.tenant_key AND f.verified_user_id=p.tenant_user_id)
      OR (f.app_id=p.hr_app AND f.open_id=p.hr_open_id))
  LEFT JOIN forge_users u ON u.id=f.user_id
  LEFT JOIN account_group_memberships a ON a.user_id=f.user_id AND a.account_group_id=p.account_group_id
  GROUP BY p.account_group_id,m.employee_id`;

// Feishu may disclose the optional tenant user ID on a later sync. Only a
// missing value may be filled. Every other part of the original proof must match.
export function sameAssessmentIdentity(original:string,current:string) {
  return `(${original} IS ${current} OR (json_extract(${original},'$.tenantUserId')=''
    AND ${original}=json_set(${current},'$.tenantUserId','')))`;
}

export const sameDirectoryRecipient = `i.account_group_id=p.account_group_id AND i.employee_id=p.id
  AND i.person_id=p.person_id AND ${sameAssessmentIdentity("i.identity_json","p.identity_json")}
  AND (i.user_id IS NULL OR i.user_id IS p.subject)`;

// The same eligibility query runs for list, transaction, dispatch and report completion.
// A manual link is authoritative. Losing it or disabling it cannot silently pick another account.
export const assessmentPeople = `WITH runtime(g,hr,web,tenant) AS (VALUES(?,?,?,?)),
  contacts AS MATERIALIZED (${contacts}),
  eligible AS MATERIALIZED (
    SELECT e.account_group_id,e.id,b.version binding_version,c.person_id,c.identity_json,c.union_id,
      coalesce(u.id,c.user_id) subject,coalesce(u.username,c.username) username,coalesce(f.id,c.binding_id) binding_id,
      CASE WHEN c.enabled=1 THEN c.user_id END directory_subject,
      CASE WHEN f.tenant_key=x.tenant AND f.app_id IN (x.hr,x.web) AND f.verified_binding_id=f.id
        THEN nullif(f.verified_union_id,'') END binding_union_id,
      CASE WHEN f.enabled=1 AND (x.web IS NULL OR (f.app_id=x.web AND f.tenant_key=x.tenant)) THEN 'open_id'
        WHEN f.enabled=1 AND f.app_id=x.hr AND c.valid AND c.user_id=u.id THEN 'union_id' END notify_via,
      CASE WHEN c.person_id IS NOT NULL AND c.valid IS NOT 1 THEN NULL
        WHEN c.tenant_user_id<>'' AND f.tenant_key=x.tenant AND f.verified_binding_id=f.id
          AND f.verified_user_id NOT IN ('',c.tenant_user_id) THEN NULL
        WHEN EXISTS(SELECT 1 FROM probation_org_people p JOIN probation_org_state s ON ${directoryGeneration}
          WHERE p.account_group_id=e.account_group_id AND p.tenant_key=f.tenant_key AND f.app_id IN (p.hr_app,p.web_app)
            AND ((f.app_id=p.hr_app AND f.open_id=p.hr_open_id) OR (f.verified_binding_id=f.id AND
              ((p.union_id<>'' AND f.verified_union_id=p.union_id) OR (p.tenant_user_id<>'' AND f.verified_user_id=p.tenant_user_id))))
            AND (p.staff_status IN ('blocked','review') OR EXISTS(SELECT 1 FROM contacts other
              WHERE other.account_group_id=p.account_group_id AND other.source_id=p.archive_source_id AND other.employee_id<>e.id)))
          THEN NULL
        WHEN b.user_id IS NOT NULL THEN CASE WHEN u.id IS NOT NULL
          AND (c.user_id IS NULL OR c.user_id=u.id)
          AND (c.person_id IS NULL OR f.verified_union_id IS NULL OR f.verified_union_id IN ('',c.union_id))
          THEN 'task' END
        WHEN c.valid AND (c.user_id IS NULL OR c.enabled=1) THEN 'directory'
      END route
    FROM runtime x JOIN account_groups g ON g.id=x.g AND g.status='active'
    JOIN ${canonicalEmployeeRows("active_roster")} e ON e.account_group_id=g.id
    LEFT JOIN employee_account_bindings b ON b.account_group_id=e.account_group_id AND b.employee_id=e.id
    LEFT JOIN (${activePeople}) u ON u.account_group_id=e.account_group_id AND u.id=b.user_id
    LEFT JOIN feishu_bindings f ON f.account_group_id=e.account_group_id AND f.user_id=u.id
    LEFT JOIN contacts c ON c.account_group_id=e.account_group_id AND c.employee_id=e.id
    WHERE NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs j WHERE j.target_group_id=g.id)
  ), preferences AS (
    SELECT p.*, NOT (${notMutedFeishuUserSql("p.account_group_id","p.subject")}) muted FROM eligible p
  )
  SELECT p.*,CASE
    WHEN EXISTS(SELECT 1 FROM assessment_directory_invitations i WHERE i.account_group_id=p.account_group_id
      AND i.status='pending' AND ((i.employee_id=p.id AND p.union_id IS NULL)
        OR (i.employee_id<>p.id AND i.user_id<>'' AND i.user_id=p.subject)
        OR (json_extract(i.identity_json,'$.unionId')=coalesce(p.union_id,p.binding_union_id)
          AND NOT (${sameDirectoryRecipient})))) THEN NULL
    WHEN EXISTS(SELECT 1 FROM forge_action_items a WHERE a.account_group_id=p.account_group_id
      AND a.source_type='${ASSESSMENT_SOURCE}' AND a.source_id=p.subject AND a.status='pending' AND a.deleted_at=''
      AND (lower(a.assigned_to)<>lower(p.username) OR coalesce(json_extract(a.metadata,'$.employeeId'),p.id)<>p.id)) THEN NULL
    WHEN route='directory' AND muted THEN 'task' ELSE route END channel FROM preferences p`;

export type AssessmentScope = "fulfillment" | "ceiling" | "both";

export function parseAssessmentScope(value: unknown): AssessmentScope {
  return value === "ceiling" || value === "both" ? value : "fulfillment";
}

export function assessmentScopeMeta(scope: AssessmentScope, useUnifiedEntry = false) {
  if (scope === "ceiling") {
    return {
      title: "完成潜能上限与方向测评",
      detail: "请结合陌生微场景推演、特质权衡与深度开放题作答，生成报告后待办会自动完成。",
      cardDetailPrefix: "请完成潜能上限与方向测评。",
      completedDetail: "潜能上限与方向测评已完成。",
      path: `${TALENT_ASSESSMENT_PATH}?tool=ceiling`,
    };
  }
  if (scope === "both") {
    return {
      title: "完成双套人才测评（潜能发挥度 + 潜能上限）",
      detail: "可两套连着做或分次完成；两套报告均生成后待办会自动完成，并可合并生成双测综合报告。",
      cardDetailPrefix: "请完成两套人才测评（潜能发挥度测评 + 潜能上限与方向测评），可单做也可连着做。",
      completedDetail: "双套人才测评均已完成，可查看独立报告并生成双测综合报告。",
      path: `${TALENT_ASSESSMENT_PATH}?mode=both`,
    };
  }
  return {
    title: "完成潜能发挥度测评",
    detail: "请根据实际经历作答，生成报告后待办会自动完成。",
    cardDetailPrefix: "请完成潜能发挥度测评。",
    completedDetail: "潜能发挥度测评已完成。",
    path: useUnifiedEntry ? `${TALENT_ASSESSMENT_PATH}?tool=fulfillment` : ASSESSMENT_PATH,
  };
}

// Start with this account's open invitations. The correlated check below then
// verifies the same current employee and Feishu identity as report completion.
export function pendingDirectoryAssessments(scope:TenantScope) {
  return {
    sql: `SELECT i.account_group_id,i.id,i.created_by,i.due_at,i.assessment_scope,i.created_at,i.updated_at,f.user_id
      FROM feishu_bindings f JOIN assessment_directory_invitations i ON i.account_group_id=f.account_group_id
        AND i.status='pending' AND (i.user_id IS NULL OR i.user_id=f.user_id)
        AND json_extract(i.identity_json,'$.unionId')=f.verified_union_id
      WHERE f.account_group_id=? AND f.user_id=? AND f.enabled=1
        AND NOT EXISTS(SELECT 1 FROM forge_action_items a WHERE a.account_group_id=i.account_group_id
          AND a.source_type='${ASSESSMENT_SOURCE}' AND a.source_id=f.user_id AND a.status IN ('pending','snoozed')
          AND a.deleted_at='' AND a.project_id='' AND lower(a.assigned_to)=lower(?))
        AND EXISTS(SELECT 1 FROM (${assessmentPeople}) p WHERE ${sameDirectoryRecipient}
          AND p.channel IS NOT NULL AND p.directory_subject=f.user_id)`,
    bindings: [scope.accountGroupId,scope.actorUserId,scope.actorUsername,...assessmentApps(scope.accountGroupId)],
  };
}

export function directoryAssessmentWorkItemProjection(scope:TenantScope) {
  const pending = pendingDirectoryAssessments(scope);
  return {
    sql: `SELECT i.account_group_id,'${DIRECTORY_ASSESSMENT_PREFIX}'||i.id AS id,i.created_by,x.username AS assigned_to,
      'task' AS item_type,'' AS project_id,'${ASSESSMENT_SOURCE}' AS source_type,i.user_id AS source_id,
      CASE i.assessment_scope
        WHEN 'ceiling' THEN '完成潜能上限与方向测评'
        WHEN 'both' THEN '完成双套人才测评（潜能发挥度 + 潜能上限）'
        ELSE '完成潜能发挥度测评' END AS title,
      CASE i.assessment_scope
        WHEN 'ceiling' THEN '请结合陌生微场景推演、特质权衡与深度开放题作答，生成报告后待办会自动完成。'
        WHEN 'both' THEN '可两套连着做或分次完成；两套报告均生成后待办会自动完成，并可合并生成双测综合报告。'
        ELSE '请根据实际经历作答，生成报告后待办会自动完成。' END AS detail,
      'medium' AS priority,'pending' AS status,i.due_at,'' AS snoozed_until,'' AS deleted_at,
      json_object('originPath',
        CASE i.assessment_scope
          WHEN 'ceiling' THEN '${TALENT_ASSESSMENT_PATH}?tool=ceiling'
          WHEN 'both' THEN '${TALENT_ASSESSMENT_PATH}?mode=both'
          ELSE '${ASSESSMENT_PATH}' END,
        'assessmentScope', i.assessment_scope) AS metadata,
      1 AS version,i.created_at,i.updated_at,'ws_default' AS workspace_id
      FROM (${pending.sql}) i JOIN actor x ON x.account_group_id=i.account_group_id`,
    bindings: pending.bindings,
  };
}

function assessmentCard(dueAt:string, scope:AssessmentScope = "fulfillment", customPath?:string) {
  const meta = assessmentScopeMeta(scope);
  return {
    title:"FORGE · 人才测评邀请",
    detail:meta.cardDetailPrefix+(dueAt?"截止日期 "+dueAt:""),
    path:customPath || meta.path,
    buttonLabel:"开始测评",
  };
}

type BoundAssessment = {id:string;user_id:string;binding_id:string;source_id:string};
async function boundAssessmentTarget(db:D1Database,config:FeishuConfig,row:BoundAssessment) {
  const apps = assessmentApps(config.groupId);
  if (apps[2] && (apps[2]!==config.appId || apps[3]!==config.tenantKey)) return null;
  return db.prepare(`SELECT p.notify_via,p.union_id,f.open_id,a.due_at,a.snoozed_until,a.status,p.muted,
      coalesce(json_extract(a.metadata,'$.assessmentScope'),'fulfillment') assessment_scope,
      coalesce(json_extract(a.metadata,'$.originPath'),'') origin_path
    FROM (${assessmentPeople}) p JOIN forge_action_items a ON a.account_group_id=p.account_group_id AND a.source_id=p.subject
    JOIN feishu_bindings f ON f.account_group_id=p.account_group_id AND f.user_id=p.subject AND f.id=p.binding_id AND f.enabled=1
    WHERE a.id=? AND a.source_type=? AND a.project_id='' AND a.deleted_at='' AND a.status IN ('pending','completed')
      AND lower(a.assigned_to)=lower(p.username) AND p.subject=? AND f.id=? AND f.tenant_key=?
      AND (p.notify_via='union_id' OR (p.notify_via='open_id' AND f.app_id=?)) AND p.channel='task'
      AND p.id=coalesce(json_extract(a.metadata,'$.employeeId'),p.id)
      AND p.binding_version=coalesce(json_extract(a.metadata,'$.bindingVersion'),p.binding_version)`)
    .bind(...apps,row.source_id,ASSESSMENT_SOURCE,row.user_id,row.binding_id,config.tenantKey,config.appId)
    .first<{notify_via:string;union_id:string;open_id:string;due_at:string;snoozed_until:string;status:string;muted:number;assessment_scope:string;origin_path:string}>();
}

export async function refreshedAssessmentCard(db:D1Database,config:FeishuConfig,row:BoundAssessment) {
  const target = await boundAssessmentTarget(db,config,row);
  if (!target) return null;
  const scope = parseAssessmentScope(target.assessment_scope);
  const meta = assessmentScopeMeta(scope);
  const path = target.origin_path || meta.path;
  return target.status==="completed"
    ? {title:"FORGE · 人才测评已完成",detail:meta.completedDetail,path,buttonLabel:"查看测评",actions:[]}
    : assessmentCard(target.due_at, scope, path);
}

export async function boundAssessmentCard(db:D1Database,config:FeishuConfig,row:BoundAssessment):Promise<FeishuCard|null> {
  const target = await boundAssessmentTarget(db,config,row);
  if (!target || target.status!=="pending" || target.muted ||
    (target.snoozed_until && Date.parse(target.snoozed_until)>Date.now())) return null;
  const scope = parseAssessmentScope(target.assessment_scope);
  const address = target.notify_via==="union_id"
    ? {recipient:{type:"union_id" as const,id:target.union_id}} : {openId:target.open_id};
  return {...assessmentCard(target.due_at, scope, target.origin_path || undefined),uuid:row.id,...address};
}

export function completeDirectoryInvitation(db:D1Database,scope:TenantScope,report:{id:string;version:number;started_at:string},now:string) {
  // The preceding task update already consumed changes(). Check the exact report
  // version saved in this transaction so a cancelled or older job cannot close an invitation.
  return db.prepare(`UPDATE assessment_directory_invitations AS i SET status='completed',updated_at=?
    WHERE i.account_group_id=? AND i.status='pending' AND i.created_at<=?
    AND (i.assessment_scope='fulfillment'
      OR (i.assessment_scope='both' AND EXISTS(
        SELECT 1 FROM potential_ceiling_assessments c
        WHERE c.account_group_id=i.account_group_id AND c.user_id=? AND c.status='completed' AND c.updated_at>=i.created_at
      )))
    AND EXISTS(SELECT 1 FROM personal_potential_assessments r WHERE r.account_group_id=i.account_group_id
      AND r.user_id=? AND r.id=? AND r.status='completed' AND r.version=? AND r.started_at=? AND r.updated_at=?)
    AND EXISTS(SELECT 1 FROM (${assessmentPeople}) p WHERE ${sameDirectoryRecipient}
      AND p.channel IS NOT NULL AND p.directory_subject=?)`)
    .bind(now,scope.accountGroupId,report.started_at,scope.actorUserId,scope.actorUserId,report.id,report.version+1,report.started_at,now,
      ...assessmentApps(scope.accountGroupId),scope.actorUserId);
}

export function completeCeilingDirectoryInvitation(db:D1Database,scope:TenantScope,report:{id:string;version:number;started_at:string},now:string) {
  return db.prepare(`UPDATE assessment_directory_invitations AS i SET status='completed',updated_at=?
    WHERE i.account_group_id=? AND i.status='pending' AND i.created_at<=?
    AND (i.assessment_scope='ceiling'
      OR (i.assessment_scope='both' AND EXISTS(
        SELECT 1 FROM personal_potential_assessments f
        WHERE f.account_group_id=i.account_group_id AND f.user_id=? AND f.status='completed' AND f.updated_at>=i.created_at
      )))
    AND EXISTS(SELECT 1 FROM potential_ceiling_assessments c WHERE c.account_group_id=i.account_group_id
      AND c.user_id=? AND c.id=? AND c.status='completed' AND c.version=? AND c.started_at=? AND c.updated_at=?)
    AND EXISTS(SELECT 1 FROM (${assessmentPeople}) p WHERE ${sameDirectoryRecipient}
      AND p.channel IS NOT NULL AND p.directory_subject=?)`)
    .bind(now,scope.accountGroupId,report.started_at,scope.actorUserId,scope.actorUserId,report.id,report.version+1,report.started_at,now,
      ...assessmentApps(scope.accountGroupId),scope.actorUserId);
}

export const assessmentRateLimited = (code:string) => ["HTTP_429","API_99991400","API_230020"].includes(code);

export async function dispatchDirectoryAssessments(db:D1Database,config:FeishuConfig,
  send:(input:FeishuCard,config:FeishuConfig)=>Promise<{messageId:string}>,now:string) {
  const counts = {sent:0,skipped:0,failed:0};
  const apps = assessmentApps(config.groupId);
  if (apps[2]!==config.appId || apps[3]!==config.tenantKey) return counts;
  const queue = await db.prepare(`SELECT id FROM assessment_directory_invitations
    WHERE account_group_id=? AND delivery='pending' ORDER BY created_at,id LIMIT 12`).bind(config.groupId).all<{id:string}>();
  async function deliver({id}:{id:string}) {
    // Check and claim one recipient together. A competing worker changes no rows.
    const row = await db.prepare(`UPDATE assessment_directory_invitations
      SET delivery=iif(eligible,'sending','skipped'),error_code=iif(eligible,'','NO_LONGER_ELIGIBLE'),
        status=iif(NOT eligible AND status='pending','cancelled',status),updated_at=?
      FROM (SELECT EXISTS(
        SELECT 1 FROM (${assessmentPeople}) p JOIN assessment_directory_invitations i ON ${sameDirectoryRecipient}
        WHERE i.id=? AND i.status='pending' AND p.channel='directory'
          AND (i.binding_id IS NULL OR i.binding_id=p.binding_id)) eligible)
      WHERE account_group_id=? AND id=? AND delivery='pending'
        AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=?)
      RETURNING due_at,assessment_scope,delivery,json_extract(identity_json,'$.unionId') union_id`)
      .bind(now,...apps,id,config.groupId,id,config.groupId).first<{due_at:string;assessment_scope:string;delivery:string;union_id:string}>();
    if (!row) return;
    if (row.delivery==="skipped") { counts.skipped++; return; }
    async function finish(delivery:"sent"|"failed",code:string,messageId:string,cancel:boolean) {
      await db.prepare(`UPDATE assessment_directory_invitations
        SET delivery=?,error_code=?,message_id=?,status=CASE WHEN ? AND status='pending' THEN 'cancelled' ELSE status END,updated_at=?
        WHERE account_group_id=? AND id=? AND delivery='sending'`)
        .bind(delivery,code,messageId,Number(cancel),now,config.groupId,id).run();
      counts[delivery]++;
    }
    let response;
    try {
      const cardScope = parseAssessmentScope(row.assessment_scope);
      response = await send({...assessmentCard(row.due_at, cardScope),uuid:id,recipient:{type:"union_id",id:row.union_id}},config);
    } catch (error) {
      // An uncertain outcome must not create a second private message.
      const rejected = error instanceof FeishuError && (!error.retryable || assessmentRateLimited(error.code));
      return finish("failed",error instanceof FeishuError ? error.code : "DELIVERY_UNKNOWN","",rejected);
    }
    return finish("sent","",response.messageId,false);
  }
  for (let i=0;i<queue.results.length;i+=4) await Promise.all(queue.results.slice(i,i+4).map(deliver));
  return counts;
}
