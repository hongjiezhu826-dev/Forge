import {expectedHttpError} from '../lib/server/httpErrors';
import {projectAccessPredicate,projectScope,type ProjectActor} from './projectTenancy';
import type {TenantScope} from './accountGroupTypes';
import {runTenantTransaction,tenantTransactionCheck} from './tenantTransactions';

/** A retro meeting is the weekly review slot: when it happens, who joins, what we decided and what is next. */
export type ReviewMeetingTodo={id:string;text:string;owner:string;dueDate:string;done:boolean};
export type ReviewMeetingFile={id:string;fileName:string;contentType:string;size:number;uploadedBy:string;createdAt:string};
export type ReviewMeeting={
  id:string;meetingNo:number;title:string;startsAt:string;durationMinutes:number;milestoneId:string;
  attendees:string[];todos:ReviewMeetingTodo[];minutes:string;revision:number;
  feishuEventId:string;feishuSyncedAt:string;feishuError:string;updatedAt:string;files:ReviewMeetingFile[];
};

export type ReviewMeetingActor=ProjectActor&{userId?:string};
type MeetingRow={
  id:string;meeting_no:number;title:string;starts_at:string;duration_minutes:number;milestone_id:string;
  attendees:string;todos:string;minutes:string;revision:number;
  feishu_event_id:string;feishu_synced_at:string;feishu_error:string;updated_at:string;
};

/** Meetings are hours, not days: the user asked for a slot precise to the hour. */
const STARTS_AT_PATTERN=/^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):00$/u;
const DAY_PATTERN=/^\d{4}-\d{2}-\d{2}$/u;
const CONTROL_CHARS=/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/u;
const MEETING_COLUMNS='id,meeting_no,title,starts_at,duration_minutes,milestone_id,attendees,todos,minutes,revision,feishu_event_id,feishu_synced_at,feishu_error,updated_at';

function reviewText(value:unknown,max:number,required=false){
  if(value===undefined&&!required)return '';
  if(typeof value!=='string')throw expectedHttpError('invalid_request');
  const text=value.trim();
  if((required&&!text)||text.length>max||CONTROL_CHARS.test(text))throw expectedHttpError('invalid_request');
  return text;
}
function reviewNumber(value:unknown,min:number,max:number,fallback?:number){
  if((value===undefined||value==='')&&fallback!==undefined)return fallback;
  if(!Number.isInteger(value)||Number(value)<min||Number(value)>max)throw expectedHttpError('invalid_request');
  return Number(value);
}
function reviewStartsAt(value:unknown){
  const text=reviewText(value,16,true);
  if(!STARTS_AT_PATTERN.test(text))throw expectedHttpError('invalid_request');
  return text;
}
/** Usernames keep their casing, but the same account can only appear once. */
function reviewAttendees(value:unknown){
  if(value===undefined)return [] as string[];
  if(!Array.isArray(value)||value.length>30)throw expectedHttpError('invalid_request');
  const seen=new Set<string>();
  const list:string[]=[];
  for(const entry of value){
    const username=reviewText(entry,64,true);
    if(seen.has(username.toLowerCase()))continue;
    seen.add(username.toLowerCase());
    list.push(username);
  }
  return list;
}
function reviewTodos(value:unknown):ReviewMeetingTodo[]{
  if(value===undefined)return [] as ReviewMeetingTodo[];
  if(!Array.isArray(value)||value.length>30)throw expectedHttpError('invalid_request');
  return value.map((entry)=>{
    if(!entry||typeof entry!=='object'||Array.isArray(entry))throw expectedHttpError('invalid_request');
    const raw=entry as Record<string,unknown>;
    const dueDate=reviewText(raw.dueDate,10);
    if(dueDate&&!DAY_PATTERN.test(dueDate))throw expectedHttpError('invalid_request');
    return {id:reviewText(raw.id,40)||crypto.randomUUID(),text:reviewText(raw.text,500,true),owner:reviewText(raw.owner,64),dueDate,
      done:raw.done===true||raw.done==='true'};
  });
}
function meetingRow(row:MeetingRow):ReviewMeeting{
  let attendees:string[]=[],todos:ReviewMeetingTodo[]=[];
  // A malformed column must not blank the whole list view.
  try{const parsed=JSON.parse(row.attendees);if(Array.isArray(parsed))attendees=parsed.filter((item)=>typeof item==='string') as string[];}catch{}
  try{const parsed=JSON.parse(row.todos);if(Array.isArray(parsed))todos=parsed as ReviewMeetingTodo[];}catch{}
  return {id:row.id,meetingNo:row.meeting_no,title:row.title,startsAt:row.starts_at,durationMinutes:row.duration_minutes,
    milestoneId:row.milestone_id,attendees,todos,minutes:row.minutes,revision:row.revision,
    feishuEventId:row.feishu_event_id,feishuSyncedAt:row.feishu_synced_at,feishuError:row.feishu_error,updatedAt:row.updated_at,files:[]};
}

function meetingProjectPredicate(scope:TenantScope,projectId:string,management=false,write=false){
  const access=projectAccessPredicate(scope,management);
  return {sql:`EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=? AND p.id=? AND p.deleted_at=''
    ${write?"AND p.lifecycle<>'archived' AND p.status NOT IN ('archived','completed','closed')":''} AND ${access.sql})`,
    bindings:[scope.accountGroupId,projectId,...access.bindings]};
}
async function requireMeetingProject(db:D1Database,scope:TenantScope,projectId:string){
  const predicate=meetingProjectPredicate(scope,projectId);
  if(!await db.prepare(`SELECT 1 WHERE ${predicate.sql}`).bind(...predicate.bindings).first())throw expectedHttpError('resource_not_found');
}
/** Writing minutes needs the same authority as running the project; plain members may read. */
export async function resolveMeetingWriter(db:D1Database,actor:ReviewMeetingActor,projectId:string){
  const scope=await projectScope(db,actor.username,actor.accountGroup,actor.role);
  await requireMeetingProject(db,scope,projectId);
  const management=meetingProjectPredicate(scope,projectId,true,true);
  if(!await db.prepare(`SELECT 1 WHERE ${management.sql}`).bind(...management.bindings).first())throw expectedHttpError('access_denied');
  return scope;
}
async function resolveMeetingReader(db:D1Database,actor:ReviewMeetingActor,projectId:string){
  const scope=await projectScope(db,actor.username,actor.accountGroup,actor.role);
  await requireMeetingProject(db,scope,projectId);
  return scope;
}
/** Attendees must be real active accounts; otherwise the Feishu invite silently drops them. */
async function requireActiveAttendees(db:D1Database,usernames:string[]){
  if(!usernames.length)return;
  const found=await db.prepare(`SELECT COUNT(*) AS matched FROM json_each(?) j
    WHERE EXISTS(SELECT 1 FROM forge_users u WHERE u.status='active' AND lower(u.username)=lower(CAST(j.value AS TEXT)))`)
    .bind(JSON.stringify(usernames)).first<{matched:number}>();
  if(Number(found?.matched??0)!==usernames.length)throw expectedHttpError('invalid_request');
}
function meetingParam(value:unknown,max=120){
  const text=reviewText(value,max,true);
  if(!/^[A-Za-z0-9_-]+$/u.test(text))throw expectedHttpError('invalid_request');
  return text;
}

function meetingInput(value:unknown){
  if(!value||typeof value!=='object'||Array.isArray(value))throw expectedHttpError('invalid_request');
  const raw=value as Record<string,unknown>;
  return {
    projectId:meetingParam(raw.projectId),
    id:raw.id===undefined||raw.id===''?'':meetingParam(raw.id),
    meetingNo:reviewNumber(raw.meetingNo,1,9999),
    title:reviewText(raw.title,200,true),
    startsAt:reviewStartsAt(raw.startsAt),
    durationMinutes:reviewNumber(raw.durationMinutes,1,720,60),
    milestoneId:reviewText(raw.milestoneId,120),
    attendees:reviewAttendees(raw.attendees),
    todos:reviewTodos(raw.todos),
    minutes:reviewText(raw.minutes,8000),
    revision:reviewNumber(raw.revision,0,100000,0),
  };
}

export async function listReviewMeetings(db:D1Database,actor:ReviewMeetingActor,value:unknown){
  const projectId=meetingParam((value as {projectId?:unknown}|null)?.projectId);
  const scope=await resolveMeetingReader(db,actor,projectId);
  const rows=(await db.prepare(`SELECT ${MEETING_COLUMNS} FROM project_review_meetings
    WHERE account_group_id=? AND project_id=? AND deleted_at='' ORDER BY starts_at DESC, meeting_no DESC LIMIT 100`)
    .bind(scope.accountGroupId,projectId).all<MeetingRow>()).results;
  const files=(await db.prepare(`SELECT id,meeting_id,file_name,content_type,size,uploaded_by,created_at FROM project_review_meeting_files
    WHERE account_group_id=? AND project_id=? AND deleted_at='' ORDER BY created_at`).bind(scope.accountGroupId,projectId)
    .all<{id:string;meeting_id:string;file_name:string;content_type:string;size:number;uploaded_by:string;created_at:string}>()).results;
  const meetings=rows.map(meetingRow);
  const byId=new Map(meetings.map((meeting)=>[meeting.id,meeting]));
  for(const file of files)byId.get(file.meeting_id)?.files.push({id:file.id,fileName:file.file_name,contentType:file.content_type,
    size:file.size,uploadedBy:file.uploaded_by,createdAt:file.created_at});
  // Re-verify membership after the reads so a revocation mid-request cannot leak rows.
  await requireMeetingProject(db,await projectScope(db,actor.username,actor.accountGroup,actor.role),projectId);
  return {meetings};
}

export async function saveReviewMeeting(db:D1Database,actor:ReviewMeetingActor,value:unknown){
  const input=meetingInput(value);
  const scope=await resolveMeetingWriter(db,actor,input.projectId);
  await requireActiveAttendees(db,input.attendees);
  const now=new Date().toISOString();
  const id=input.id||crypto.randomUUID();
  const attendees=JSON.stringify(input.attendees),todos=JSON.stringify(input.todos);
  const statement=input.revision===0
    ? db.prepare(`INSERT INTO project_review_meetings(account_group_id,id,project_id,meeting_no,title,starts_at,duration_minutes,
        milestone_id,attendees,todos,minutes,revision,created_by,created_at,updated_at)
      SELECT ?,?,?,?,?,?,?,?,?,?,?,1,?,?,? WHERE NOT EXISTS(SELECT 1 FROM project_review_meetings
        WHERE account_group_id=? AND id=?)`)
      .bind(scope.accountGroupId,id,input.projectId,input.meetingNo,input.title,input.startsAt,input.durationMinutes,
        input.milestoneId,attendees,todos,input.minutes,scope.actorUsername,now,now,scope.accountGroupId,id)
    : db.prepare(`UPDATE project_review_meetings SET meeting_no=?,title=?,starts_at=?,duration_minutes=?,milestone_id=?,attendees=?,todos=?,minutes=?,
        revision=revision+1,updated_at=?,feishu_synced_at='',feishu_error=''
      WHERE account_group_id=? AND project_id=? AND id=? AND deleted_at='' AND revision=?`)
      .bind(input.meetingNo,input.title,input.startsAt,input.durationMinutes,input.milestoneId,attendees,todos,input.minutes,now,
        scope.accountGroupId,input.projectId,id,input.revision);
  await runTenantTransaction(db,scope,[statement],{
    requiredChanges:[0],
    checks:[tenantTransactionCheck(db,`EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=? AND p.id=? AND p.deleted_at=''
      AND p.lifecycle<>'archived' AND p.status NOT IN ('archived','completed','closed'))`,scope.accountGroupId,input.projectId)],
  });
  return readMeeting(db,actor,input.projectId,id);
}

/** Soft delete keeps the meeting number reserved for the audit trail. */
export async function deleteReviewMeeting(db:D1Database,actor:ReviewMeetingActor,value:unknown){
  const raw=(value??{}) as Record<string,unknown>;
  const projectId=meetingParam(raw.projectId),id=meetingParam(raw.id),revision=reviewNumber(raw.revision,1,100000);
  const scope=await resolveMeetingWriter(db,actor,projectId);
  const now=new Date().toISOString();
  const statement=db.prepare(`UPDATE project_review_meetings SET deleted_at=?,revision=revision+1,updated_at=?
    WHERE account_group_id=? AND project_id=? AND id=? AND deleted_at='' AND revision=?`)
    .bind(now,now,scope.accountGroupId,projectId,id,revision);
  // Minutes attachments ride on the meeting: leaving them live would keep them downloadable
  // after the meeting itself is gone.
  const files=db.prepare(`UPDATE project_review_meeting_files SET deleted_at=?
    WHERE account_group_id=? AND project_id=? AND meeting_id=? AND deleted_at=''`)
    .bind(now,scope.accountGroupId,projectId,id);
  await runTenantTransaction(db,scope,[statement,files],{requiredChanges:[0]});
  return {id};
}

async function readMeeting(db:D1Database,actor:ReviewMeetingActor,projectId:string,id:string){
  const scope=await resolveMeetingReader(db,actor,projectId);
  const row=await db.prepare(`SELECT ${MEETING_COLUMNS} FROM project_review_meetings
    WHERE account_group_id=? AND project_id=? AND id=? AND deleted_at=''`).bind(scope.accountGroupId,projectId,id).first<MeetingRow>();
  if(!row)throw expectedHttpError('state_conflict');
  const meeting=meetingRow(row);
  const files=(await db.prepare(`SELECT ${FILE_COLUMNS} FROM project_review_meeting_files
    WHERE account_group_id=? AND project_id=? AND meeting_id=? AND deleted_at='' ORDER BY created_at`)
    .bind(scope.accountGroupId,projectId,id).all<FileRow>()).results;
  for(const file of files)meeting.files.push(fileRow(file));
  return {meeting};
}

type FileRow={id:string;meeting_id:string;file_name:string;content_type:string;size:number;object_key:string;uploaded_by:string;created_at:string};
const FILE_COLUMNS='id,meeting_id,file_name,content_type,size,object_key,uploaded_by,created_at';
/** Minutes attachments are small documents, not deliverables: 20MB is plenty. */
export const REVIEW_FILE_MAX_BYTES=20*1024*1024;

function fileRow(row:FileRow):ReviewMeetingFile{
  return {id:row.id,fileName:row.file_name,contentType:row.content_type,size:row.size,uploadedBy:row.uploaded_by,createdAt:row.created_at};
}

async function requireMeetingRecord(db:D1Database,scope:TenantScope,projectId:string,meetingId:string){
  if(!await db.prepare(`SELECT 1 FROM project_review_meetings WHERE account_group_id=? AND project_id=? AND id=? AND deleted_at=''`)
    .bind(scope.accountGroupId,projectId,meetingId).first())throw expectedHttpError('resource_not_found');
}

/** Attach a stored object to an existing meeting. Same management authority as writing the meeting itself. */
export async function attachReviewMeetingFile(db:D1Database,actor:ReviewMeetingActor,value:unknown){
  const raw=(value??{}) as Record<string,unknown>;
  const projectId=meetingParam(raw.projectId),meetingId=meetingParam(raw.meetingId);
  const fileName=reviewText(raw.fileName,200,true);
  const contentType=reviewText(raw.contentType,120,true);
  const objectKey=reviewText(raw.objectKey,400,true);
  const size=reviewNumber(raw.size,1,REVIEW_FILE_MAX_BYTES);
  const scope=await resolveMeetingWriter(db,actor,projectId);
  await requireMeetingRecord(db,scope,projectId,meetingId);
  const id=crypto.randomUUID(),now=new Date().toISOString();
  await runTenantTransaction(db,scope,[db.prepare(`INSERT INTO project_review_meeting_files
    (account_group_id,id,project_id,meeting_id,file_name,content_type,size,object_key,uploaded_by,created_at)
    VALUES(?,?,?,?,?,?,?,?,?,?)`)
    .bind(scope.accountGroupId,id,projectId,meetingId,fileName,contentType,size,objectKey,scope.actorUsername,now)],{requiredChanges:[0]});
  return {file:{id,fileName,contentType,size,uploadedBy:scope.actorUsername,createdAt:now} as ReviewMeetingFile};
}

/** Reading an attachment needs the object key, which the list view never exposes. */
export async function readReviewMeetingFileObject(db:D1Database,actor:ReviewMeetingActor,value:unknown){
  const raw=(value??{}) as Record<string,unknown>;
  const projectId=meetingParam(raw.projectId),id=meetingParam(raw.id);
  const scope=await resolveMeetingReader(db,actor,projectId);
  const row=await db.prepare(`SELECT f.id,f.meeting_id,f.file_name,f.content_type,f.size,f.object_key,f.uploaded_by,f.created_at
    FROM project_review_meeting_files f
    WHERE f.account_group_id=? AND f.project_id=? AND f.id=? AND f.deleted_at=''
      AND EXISTS(SELECT 1 FROM project_review_meetings m
        WHERE m.account_group_id=f.account_group_id AND m.id=f.meeting_id AND m.deleted_at='')`)
    .bind(scope.accountGroupId,projectId,id).first<FileRow>();
  if(!row)throw expectedHttpError('resource_not_found');
  // Re-verify membership after the read so a revocation mid-request cannot leak the object.
  await requireMeetingProject(db,await projectScope(db,actor.username,actor.accountGroup,actor.role),projectId);
  return {file:{...fileRow(row),objectKey:row.object_key}};
}

export async function deleteReviewMeetingFile(db:D1Database,actor:ReviewMeetingActor,value:unknown){
  const raw=(value??{}) as Record<string,unknown>;
  const projectId=meetingParam(raw.projectId),id=meetingParam(raw.id);
  const scope=await resolveMeetingWriter(db,actor,projectId);
  const now=new Date().toISOString();
  await runTenantTransaction(db,scope,[db.prepare(`UPDATE project_review_meeting_files SET deleted_at=?
    WHERE account_group_id=? AND project_id=? AND id=? AND deleted_at=''`).bind(now,scope.accountGroupId,projectId,id)],
    {requiredChanges:[0]});
  return {id};
}
