import {taskDeadlineUtcSql} from './taskDeadline';

/** Hourly system writer: explicit group and project predicates, no impersonated user. */
export async function materializeProjectCollaboration(db:D1Database,now=new Date().toISOString()){
 const instant=new Date(now);
 const today=instant.toLocaleDateString('en-CA',{timeZone:'Asia/Shanghai'});
 const active=`p.deleted_at='' AND g.status='active' AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs j WHERE j.target_group_id=p.account_group_id)`;
 const recipient=`u.status='active' AND m.status='active' AND (u.platform_role='platform_owner' OR EXISTS(SELECT 1 FROM account_group_memberships gm WHERE gm.account_group_id=p.account_group_id AND gm.user_id=u.id AND gm.status='active' AND gm.role<>'visitor')) AND NOT EXISTS(SELECT 1 FROM forge_credential_reset_requirements r WHERE r.user_id=u.id AND r.resolved_at='')`;
 let events=0,reminders=0;
 // Each chunk atomically inserts notifications and marks exactly those events delivered.
 for(let page=0;page<20;page++){
  const rows=(await db.prepare(`SELECT e.account_group_id,e.id FROM project_collaboration_events e JOIN account_groups g ON g.id=e.account_group_id WHERE e.processed_at='' AND g.status='active' AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs j WHERE j.target_group_id=e.account_group_id) ORDER BY e.created_at,e.id LIMIT 100`).all<{account_group_id:string;id:string}>()).results;
  if(!rows.length)break;
  for(const event of rows){
   const results=await db.batch([
    db.prepare(`INSERT INTO project_notifications(account_group_id,id,project_id,recipient_username,actor_username,notification_type,title,message,deliverable_id,read_at,created_at)
      SELECT e.account_group_id,'event:'||hex(json_array(e.account_group_id,e.id,m.username)),e.project_id,m.username,e.actor,'project_event',
      CASE e.event_type WHEN 'member' THEN '项目成员发生变更' WHEN 'submission' THEN '项目提交了交付物' ELSE '项目验收结果已更新' END,p.name,'','',?
      FROM project_collaboration_events e JOIN project_hubs p ON p.account_group_id=e.account_group_id AND p.id=e.project_id JOIN account_groups g ON g.id=p.account_group_id
      JOIN project_subscriptions s ON s.account_group_id=e.account_group_id AND s.project_id=e.project_id AND s.event_type=e.event_type AND s.created_at<=e.created_at
      JOIN project_members m ON m.account_group_id=p.account_group_id AND m.project_id=p.id AND lower(m.username)=lower(s.username)
      JOIN forge_users u ON lower(u.username)=lower(m.username)
      WHERE e.account_group_id=? AND e.id=? AND e.processed_at='' AND ${active} AND ${recipient} AND p.lifecycle<>'archived'
      AND (e.event_type='member' OR EXISTS(SELECT 1 FROM project_deliverables d WHERE d.account_group_id=e.account_group_id AND d.project_id=e.project_id AND d.id=e.subject_id
        AND (d.visibility='project' OR lower(d.uploader_username)=lower(m.username) OR m.project_role IN ('sponsor','pm','pmo'))))
      ON CONFLICT DO NOTHING`).bind(now,event.account_group_id,event.id),
    db.prepare("UPDATE project_collaboration_events SET processed_at=? WHERE account_group_id=? AND id=? AND processed_at=''").bind(now,event.account_group_id,event.id),
   ]);events+=Number(results[0].meta.changes??0);
  }
 }
 let afterGroup='',afterProject='';
 for(;;){
  const projects=(await db.prepare(`SELECT p.account_group_id,p.id FROM project_hubs p JOIN account_groups g ON g.id=p.account_group_id WHERE ${active} AND p.lifecycle='active' AND p.status<>'closed'
    AND (p.account_group_id>? OR (p.account_group_id=? AND p.id>?)) ORDER BY p.account_group_id,p.id LIMIT 100`).bind(afterGroup,afterGroup,afterProject).all<{account_group_id:string;id:string}>()).results;
  for(const project of projects){
   const result=await db.prepare(`INSERT INTO project_notifications(account_group_id,id,project_id,recipient_username,actor_username,notification_type,title,message,deliverable_id,read_at,created_at)
    WITH tasks AS (
    SELECT p.account_group_id,p.id AS project_id,a.id AS task_id,m.username,a.title,a.due_at,
      ${taskDeadlineUtcSql} AS deadline_at,COALESCE(cfg.days_json,'[2,1,0]') AS days_json,COALESCE(cfg.overdue,1) AS remind_overdue
    FROM forge_action_items a JOIN project_hubs p ON p.account_group_id=a.account_group_id AND p.id=a.project_id JOIN account_groups g ON g.id=p.account_group_id
    JOIN project_members m ON m.account_group_id=p.account_group_id AND m.project_id=p.id AND lower(m.username)=lower(a.assigned_to)
    JOIN forge_users u ON lower(u.username)=lower(m.username) LEFT JOIN project_collaboration_settings cfg ON cfg.account_group_id=p.account_group_id AND cfg.project_id=p.id
    WHERE p.account_group_id=? AND p.id=? AND ${active} AND ${recipient} AND p.lifecycle='active' AND p.status<>'closed'
    AND a.deleted_at='' AND a.status IN ('pending','rejected') AND a.due_at<>'' AND COALESCE(cfg.enabled,1)=1
    ), reminders AS (
     SELECT *,deadline_at<? AS late,date(deadline_at,'+8 hours') AS due_day FROM tasks
    )
    SELECT account_group_id,'due:'||hex(json_array(account_group_id,project_id,task_id,lower(username),?,due_at,CASE WHEN late THEN 'overdue' ELSE 'due' END)),
      project_id,username,'','automation_reminder',CASE WHEN late THEN '项目任务已逾期' ELSE '项目任务即将截止' END,
      title||' · 截止 '||due_day||CASE WHEN length(due_at)=10 THEN '' ELSE strftime(' %H:%M',deadline_at,'+8 hours') END,task_id,'',?
    FROM reminders WHERE CASE WHEN late THEN remind_overdue=1
      ELSE julianday(due_day)-julianday(?) IN (SELECT value FROM json_each(days_json)) END
    ON CONFLICT DO NOTHING RETURNING 1 AS inserted`).bind(project.account_group_id,project.id,instant.toISOString(),today,now,today).all();
   reminders+=result.results.length;
  }
  const last=projects.at(-1);if(!last||projects.length<100)break;afterGroup=last.account_group_id;afterProject=last.id;
 }
 return {events,reminders};
}
