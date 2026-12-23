import type {TenantScope} from './accountGroupTypes';
import {revalidateTenantScope} from '../app/auth/accountGroupContext';
import {shanghaiDate} from '../lib/projects/stakeholders/contracts';
import {projectAccessPredicate} from './projectTenancy';

export type StakeholderAlert={id:string;projectId:string;projectName:string;stakeholderId:string;name:string;days:number;thresholdDays:number;href:string};
const contactWhere='c.account_group_id=s.account_group_id AND c.project_id=s.project_id AND c.stakeholder_id=s.id';
const cycle=`COALESCE((SELECT c.contact_date||'|'||c.id FROM project_stakeholder_contacts c WHERE ${contactWhere} ORDER BY c.contact_date DESC,c.created_at DESC,c.id DESC LIMIT 1),'created|'||s.created_at)`;
const reference=`COALESCE((SELECT MAX(c.contact_date) FROM project_stakeholder_contacts c WHERE ${contactWhere}),date(s.created_at,'+8 hours'))`;
const sources=`FROM project_stakeholders s JOIN project_hubs p ON p.account_group_id=s.account_group_id AND p.id=s.project_id
  JOIN account_groups g ON g.id=p.account_group_id LEFT JOIN project_stakeholder_settings cfg ON cfg.account_group_id=s.account_group_id AND cfg.project_id=s.project_id`;
const qualifies=`s.deleted_at='' AND p.deleted_at='' AND p.lifecycle='active' AND p.status NOT IN ('closed','archived','completed') AND g.status='active'
  AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs d WHERE d.target_group_id=s.account_group_id)
  AND s.power>=7 AND s.support<=4 AND julianday(?)-julianday(${reference})>COALESCE(cfg.threshold_days,14)`;

/** System writer: explicit enterprise/project inventory, no assumed user or fabricated actor. */
export async function materializeStakeholderAlerts(db:D1Database,now=new Date().toISOString()){
  const today=shanghaiDate(new Date(now));
  let afterGroup='',afterProject='',created=0,projects=0;
  const failures:unknown[]=[];
  for(;;){
    const page=await db.prepare(`SELECT p.account_group_id,p.id FROM project_hubs p JOIN account_groups g ON g.id=p.account_group_id
      WHERE g.status='active' AND p.deleted_at='' AND p.lifecycle='active' AND p.status NOT IN ('closed','archived','completed')
      AND (p.account_group_id>? OR (p.account_group_id=? AND p.id>?)) ORDER BY p.account_group_id,p.id LIMIT 100`)
      .bind(afterGroup,afterGroup,afterProject).all<{account_group_id:string;id:string}>();
    for(const project of page.results){
      try{
        const result=await db.prepare(`INSERT INTO project_stakeholder_alerts(account_group_id,project_id,stakeholder_id,cycle,reference_date,created_at)
          SELECT s.account_group_id,s.project_id,s.id,${cycle},${reference},? ${sources}
          WHERE s.account_group_id=? AND s.project_id=? AND ${qualifies}
          ON CONFLICT(account_group_id,project_id,stakeholder_id,cycle) DO NOTHING`)
          .bind(now,project.account_group_id,project.id,today).run();
        created+=Number(result.meta.changes??0);projects++;
      }catch(error){failures.push(error);}
    }
    const last=page.results.at(-1);if(!last||page.results.length<100)break;
    afterGroup=last.account_group_id;afterProject=last.id;
  }
  if(failures.length)throw new AggregateError(failures,`干系人提醒：${failures.length}个项目未处理完成`);
  return {created,projects};
}
export async function listStakeholderAlerts(db:D1Database,scope:TenantScope,now=new Date().toISOString()):Promise<StakeholderAlert[]>{
  await revalidateTenantScope(db,scope);
  const access=projectAccessPredicate(scope,true),today=shanghaiDate(new Date(now));
  const rows=await db.prepare(`SELECT s.id,s.project_id,p.name AS project_name,s.name,a.cycle,
    CAST(julianday(?)-julianday(${reference}) AS INTEGER) AS days,COALESCE(cfg.threshold_days,14) AS threshold_days ${sources}
    JOIN project_stakeholder_alerts a ON a.account_group_id=s.account_group_id AND a.project_id=s.project_id AND a.stakeholder_id=s.id AND a.cycle=${cycle}
    WHERE s.account_group_id=? AND ${qualifies} AND ${access.sql} ORDER BY days DESC,p.id,s.id`)
    .bind(today,scope.accountGroupId,today,...access.bindings).all<{id:string;project_id:string;project_name:string;name:string;cycle:string;days:number;threshold_days:number}>();
  await revalidateTenantScope(db,scope);
  return rows.results.map(row=>({id:`${row.project_id}:${row.id}:${row.cycle}`,projectId:row.project_id,projectName:row.project_name,stakeholderId:row.id,name:row.name,days:row.days,thresholdDays:row.threshold_days,
    href:`/projects?id=${encodeURIComponent(row.project_id)}&stakeholder=${encodeURIComponent(row.id)}&stakeholderView=contacts`}));
}
