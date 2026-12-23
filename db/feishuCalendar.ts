import { addFeishuCalendarReader, createFeishuCalendar, createFeishuCalendarEvent, deleteFeishuCalendarEvent, patchFeishuCalendarEvent, secureFeishuCalendar, syncFeishuEventAttendees, feishuEventGone, type FeishuCalendarEvent, type FeishuConfig } from "../lib/server/feishuClient";
import { feishuProjectMembers } from "./feishuAccess";
export type CalendarIo={
 createCalendar:(config:FeishuConfig,summary:string,description:string)=>Promise<{calendarId:string}>;
 addReader:(config:FeishuConfig,calendarId:string,openId:string)=>Promise<{added:boolean}>;
 createEvent:(config:FeishuConfig,calendarId:string,input:FeishuCalendarEvent)=>Promise<{eventId:string}>;
 patchEvent:(config:FeishuConfig,calendarId:string,eventId:string,input:FeishuCalendarEvent)=>Promise<void>;
 deleteEvent:(config:FeishuConfig,calendarId:string,eventId:string)=>Promise<void>;
 secureCalendar?:(config:FeishuConfig,calendarId:string)=>Promise<void>;
 syncAttendees?:(config:FeishuConfig,calendarId:string,eventId:string,openIds:string[])=>Promise<{added:number}>;
};
export const defaultCalendarIo:CalendarIo={createCalendar:createFeishuCalendar,addReader:addFeishuCalendarReader,createEvent:createFeishuCalendarEvent,patchEvent:patchFeishuCalendarEvent,deleteEvent:deleteFeishuCalendarEvent,secureCalendar:secureFeishuCalendar,syncAttendees:syncFeishuEventAttendees};
type Target={id:string;title:string;due_at:string;assigned_to:string;project_name:string;project_id:string;metadata:string};
/** Independent background job; never runs network requests inside a business transaction. */
export async function syncFeishuCalendar(db:D1Database,config:FeishuConfig|null,enabled:boolean,io:CalendarIo=defaultCalendarIo,clock=new Date()){
 if(!config||!enabled)return {created:0,updated:0,removed:0,subscribed:0};
 const group=config.groupId;
 if(await db.prepare("SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=?").bind(group).first())return {created:0,updated:0,removed:0,subscribed:0};
 const row=await db.prepare("SELECT calendar_id FROM feishu_calendar WHERE account_group_id=?").bind(group).first<{calendar_id:string}>();
 let calendarId=row?.calendar_id??"";
 if(!calendarId){
  const created=await io.createCalendar(config,"FORGE 项目日历","本站项目任务截止日自动同步，请勿手动修改。");
  calendarId=created.calendarId;
  const now=clock.toISOString();
  await db.prepare("INSERT INTO feishu_calendar(account_group_id,calendar_id,created_at,updated_at) VALUES (?,?,?,?)").bind(group,calendarId,now,now).run();
 }
 await io.secureCalendar?.(config,calendarId);
 let subscribed=0;
 const today=clock.toLocaleDateString("en-CA",{timeZone:"Asia/Shanghai"});
 const shanghaiDate=(iso:string)=>new Date(iso).toLocaleDateString("en-CA",{timeZone:"Asia/Shanghai"});
 const cutoff=shanghaiDate(new Date(clock.getTime()+14*86400000).toISOString());
 const targets=(await db.prepare(`SELECT a.id,a.title,a.due_at,a.assigned_to,a.metadata,a.project_id,p.name AS project_name
  FROM forge_action_items a JOIN project_hubs p ON p.account_group_id=a.account_group_id AND p.id=a.project_id
  WHERE a.account_group_id=? AND a.deleted_at='' AND a.status IN ('pending','rejected') AND a.due_at<>''
   AND p.deleted_at='' AND p.lifecycle='active' AND p.status<>'closed'
   AND a.due_at>=? AND a.due_at<=?
   AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs j WHERE j.target_group_id=a.account_group_id)
  ORDER BY a.due_at`).bind(group,new Date(clock.getTime()-86400000).toISOString(),new Date(clock.getTime()+16*86400000).toISOString()).all<Target>()).results
  // Deadlines are stored in UTC; calendar dates must be the assignee's Shanghai day.
  .filter(target=>{const day=shanghaiDate(target.due_at);return day>=today&&day<=cutoff;});
 const mappings=new Map((await db.prepare("SELECT task_id,event_id,content,updated_at FROM feishu_calendar_events WHERE account_group_id=?").bind(group).all<{task_id:string;event_id:string;content:string;updated_at:string}>()).results.map(m=>[m.task_id,m]));
 let created=0,updated=0;
 const now=clock.toISOString();
 const batch=[...targets].sort((a,b)=>(mappings.get(a.id)?.updated_at??'').localeCompare(mappings.get(b.id)?.updated_at??'')).slice(0,20);
 for(const target of batch){
  // Gantt span: the task's planned start date (metadata.startDate) through its deadline, both as Shanghai days.
  const due=shanghaiDate(target.due_at);
  let start=due;
  try{
   const meta=JSON.parse(target.metadata||"{}") as {startDate?:unknown};
   if(typeof meta.startDate==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(meta.startDate)&&meta.startDate<due)start=meta.startDate;
  }catch{/* malformed metadata falls back to a single-day span */}
  const input:FeishuCalendarEvent={summary:"["+target.project_name+"] "+target.title,description:"负责人："+(target.assigned_to||"未指派")+"\n打开处理："+config.origin+"/today",date:start,endDate:due};
  const content=JSON.stringify(input);
  const mapping=mappings.get(target.id);
  // Project visibility permits access; only assignment makes someone an event invitee.
  const assignee=target.assigned_to.trim().toLowerCase();
  const openIds=assignee?(await feishuProjectMembers(db,group,target.project_id,config))
   .filter(actor=>actor.username.toLowerCase()===assignee).map(actor=>actor.open_id):[];
  if(mapping?.content===content){
   subscribed+=(await io.syncAttendees?.(config,calendarId,mapping.event_id,openIds))?.added??0;
   await db.prepare("UPDATE feishu_calendar_events SET updated_at=? WHERE account_group_id=? AND task_id=?").bind(now,group,target.id).run();
   continue;
  }
  if(mapping){
   await io.patchEvent(config,calendarId,mapping.event_id,input);
   await db.prepare("UPDATE feishu_calendar_events SET content=?,updated_at=? WHERE account_group_id=? AND task_id=?").bind(content,now,group,target.id).run();
   updated++;
  }else{
   const event=await io.createEvent(config,calendarId,input);
   await db.prepare("INSERT INTO feishu_calendar_events(account_group_id,task_id,event_id,content,updated_at) VALUES (?,?,?,?,?)").bind(group,target.id,event.eventId,content,now).run();
   mappings.set(target.id,{task_id:target.id,event_id:event.eventId,content,updated_at:now});
   created++;
  }
  const eventId=mapping?.event_id??mappings.get(target.id)!.event_id;
  subscribed+=(await io.syncAttendees?.(config,calendarId,eventId,openIds))?.added??0;
 }
 // Tasks that completed, lost their deadline or fell outside the window leave the calendar.
 let removed=0;
 const eligible=new Set(targets.map(target=>target.id));
 for(const [taskId,mapping] of mappings){
  if(eligible.has(taskId))continue;
  try{await io.deleteEvent(config,calendarId,mapping.event_id);}catch(error){if(!feishuEventGone(error))throw error;}
  await db.prepare("DELETE FROM feishu_calendar_events WHERE account_group_id=? AND task_id=?").bind(group,taskId).run();
  removed++;
  if(removed>=20)break;
 }
 return {created,updated,removed,subscribed};
}
