import { getRuntimeEnv } from "../../app/runtimeEnv";
export type FeishuConfig = { appId:string;appSecret:string;tenantKey:string;origin:string;groupId:string };
export type FeishuStableIdentity = { userId?:string;unionId?:string };
export type FeishuIdentity = FeishuStableIdentity & { openId:string;tenantKey:string;name:string };
export type FeishuPersonId = {type:"open_id"|"union_id"|"user_id";id:string};
export const feishuPersonIdPatterns = {
 open_id:/^ou_[A-Za-z0-9_-]{1,120}$/u,
 union_id:/^on_[A-Za-z0-9_-]{1,120}$/u,
 user_id:/^[A-Za-z0-9_-]{1,128}$/u,
};
function stablePersonIds(profile:Record<string,unknown>):FeishuStableIdentity{
 return {
  ...(typeof profile.union_id==="string"&&feishuPersonIdPatterns.union_id.test(profile.union_id)?{unionId:profile.union_id}:{}),
  ...(typeof profile.user_id==="string"&&feishuPersonIdPatterns.user_id.test(profile.user_id)?{userId:profile.user_id}:{}),
 };
}
export class FeishuError extends Error {
 constructor(readonly code:string,readonly retryable=false,readonly retryAfterMs?:number){super("飞书请求未完成，请检查应用配置或稍后重试。");}
}
export function feishuConfig():FeishuConfig|null {
 const appId=getRuntimeEnv("FEISHU_NOTIFY_APP_ID")?.trim(),appSecret=getRuntimeEnv("FEISHU_NOTIFY_APP_SECRET")?.trim();
 const tenantKey=getRuntimeEnv("FEISHU_NOTIFY_TENANT_KEY")?.trim(),origin=getRuntimeEnv("FORGE_PUBLIC_ORIGIN")?.trim();
 if(!appId||!appSecret||!tenantKey||!origin)return null;
 try{const u=new URL(origin);if(u.protocol!=="https:"||u.username||u.password||u.origin!==origin)return null;}catch{return null;}
 return {appId,appSecret,tenantKey,origin,groupId:"ag_example"};
}
const API="https://open.feishu.cn";
export async function getFeishuContact(path: string, params: URLSearchParams, token: string) {
 const result = await json('/open-apis/contact/v3/'+path+'?'+params, undefined, token, 'GET');
 if (!result.data || typeof result.data !== 'object' || Array.isArray(result.data)) throw new FeishuError('INVALID_DIRECTORY_RESPONSE');
 return result.data as Record<string, unknown>;
}
const CALENDAR_ATTACHMENT_PREFIX="FORGE-";
async function json(path:string,body:unknown,token?:string,method?:"GET"|"POST"|"PATCH"|"DELETE",signal?:AbortSignal){
 let response:Response;
 const verb=method??(body===undefined?"GET":"POST");
 try{response=await fetch(API+path,{method:verb,headers:{"Content-Type":"application/json",...(token?{Authorization:`Bearer ${token}`}:{})},...(body===undefined?{}:{body:JSON.stringify(body)}),signal:signal??AbortSignal.timeout(12000),redirect:"manual"});}
 catch{throw new FeishuError("NETWORK",true);}
 const data=await response.json().catch(()=>null) as Record<string,unknown>|null;
 if(signal?.aborted)throw new FeishuError("NETWORK",true);
 if(!response.ok||!data||data.code!==undefined&&Number(data.code)!==0||data.error){
  const code=data?.code===undefined?NaN:Number(data.code);
  const retryAfter=response.headers.get("Retry-After");
  const retryAfterSeconds=retryAfter&&/^\d+$/u.test(retryAfter)?Number(retryAfter):NaN;
  const retryAfterMs=Number.isFinite(retryAfterSeconds)?retryAfterSeconds*1000:
    retryAfter?Math.max(0,Date.parse(retryAfter)-Date.now()):undefined;
  throw new FeishuError(Number.isFinite(code)?`API_${code}`:`HTTP_${response.status}`,
    response.status===429||response.status>=500||code===99991400||code===230020,
    Number.isFinite(retryAfterMs)?retryAfterMs:undefined);
 }
 return data;
}
let cache:{appId:string;secret:string;token:string;expires:number}|null=null;
export async function tenantToken(config:FeishuConfig,signal?:AbortSignal){
 if(cache?.appId===config.appId&&cache.secret===config.appSecret&&cache.expires>Date.now())return cache.token;
 const data=await json("/open-apis/auth/v3/tenant_access_token/internal",{app_id:config.appId,app_secret:config.appSecret},undefined,undefined,signal);
 if(typeof data.tenant_access_token!=="string")throw new FeishuError("TOKEN_MISSING");
 cache={appId:config.appId,secret:config.appSecret,token:data.tenant_access_token,expires:Date.now()+Math.max(0,Number(data.expire||0)-180)*1000};return cache.token;
}
type BotProfile = { name: string; active: boolean };
let lastBotProfile: {
  appId: string; groupId: string; tenantKey: string;
  profile: BotProfile; checkedAt: number;
} | null = null;

/** Only the name and activation state of the authenticated app are public. */
export async function feishuBotProfile(config: FeishuConfig, signal: AbortSignal) {
  const previous = lastBotProfile?.appId === config.appId &&
    lastBotProfile.groupId === config.groupId && lastBotProfile.tenantKey === config.tenantKey
    ? lastBotProfile : null;
  if (previous && Date.now() - previous.checkedAt < 5 * 60_000) return previous.profile;
  try {
    const token = await tenantToken(config, signal);
    const data = await json("/open-apis/bot/v3/info/", undefined, token, "GET", signal);
    const bot = data.bot as { app_name?: unknown; activate_status?: unknown } | undefined;
    const name = typeof bot?.app_name === "string" ? bot.app_name.trim() : "";
    const state = bot?.activate_status;
    if (name && typeof state === "number" && Number.isInteger(state) && state >= 0 && state <= 6) {
      const profile = { name, active: state === 2 };
      lastBotProfile = { appId: config.appId, groupId: config.groupId, tenantKey: config.tenantKey, profile, checkedAt: Date.now() };
      return profile;
    }
    return { name: name || previous?.profile.name || null, active: null };
  } catch (error) {
    if (!(error instanceof FeishuError)) throw error;
    return { name: previous?.profile.name ?? null, active: null };
  }
}
export function feishuAuthorizeUrl(config:FeishuConfig,state:string,path="/api/integrations/feishu/callback"){
 const url=new URL("https://accounts.feishu.cn/open-apis/authen/v1/authorize");
 url.search=new URLSearchParams({client_id:config.appId,response_type:"code",redirect_uri:config.origin+path,state}).toString();return url.toString();
}
/** Site-level calendar sync switch; dispatchers skip safely when unconfigured. */
export function feishuCalendarSyncEnabled():boolean{
 return getRuntimeEnv("FEISHU_CALENDAR_SYNC")?.trim()==="1";
}
export async function createFeishuCalendar(config:FeishuConfig,summary:string,description:string){
 const data=await json("/open-apis/calendar/v4/calendars",{summary:summary.slice(0,255),description:description.slice(0,255),permissions:"private"},await tenantToken(config));
 const calendarId=(data.data as Record<string,unknown>|undefined)?.calendar;
 const id=calendarId&&typeof calendarId==="object"?String((calendarId as Record<string,unknown>).calendar_id??""):"";
 if(!id)throw new FeishuError("CALENDAR_ID_MISSING");
 return {calendarId:id};
}
/** Best-effort reader subscription; duplicate or already-member errors are treated as success. */
export async function addFeishuCalendarReader(config:FeishuConfig,calendarId:string,openId:string){
 try{
  await json(`/open-apis/calendar/v4/calendars/${encodeURIComponent(calendarId)}/acls?user_id_type=open_id`,{role:"reader",scope:{type:"user",user_id:openId}},await tenantToken(config));
 }catch(error){
  if(!(error instanceof FeishuError)||!error.retryable)return {added:false};
  throw error;
 }
 return {added:true};
}
/** All-day by default; supplying both timestamps schedules a precise slot instead. */
// undefined preserves attachments; [] clears only attachments uploaded by this integration.
export type FeishuCalendarEvent={summary:string;description:string;date:string;endDate?:string;startTimestamp?:string;endTimestamp?:string;idempotencyKey?:string;attachments?:string[]};
function calendarEventBody(input:FeishuCalendarEvent,notify:boolean){
 const attachments=input.attachments!==undefined?{attachments:[...new Set(input.attachments)].map(file_token=>({file_token}))}:{};
 if(input.startTimestamp&&input.endTimestamp){
  return {summary:input.summary.slice(0,1000),description:input.description,need_notification:notify,attendee_ability:"can_see_others",...attachments,
   start_time:{timestamp:input.startTimestamp,timezone:"Asia/Shanghai"},end_time:{timestamp:input.endTimestamp,timezone:"Asia/Shanghai"}};
 }
 // Feishu renders all-day spans inclusively: end_time must be the last covered day, not the exclusive next day.
 const end=input.endDate&&/^\d{4}-\d{2}-\d{2}$/.test(input.endDate)&&input.endDate>=input.date?input.endDate:input.date;
 return {summary:input.summary.slice(0,1000),description:input.description,need_notification:notify,attendee_ability:"can_see_others",...attachments,
  start_time:{date:input.date,timezone:"Asia/Shanghai"},end_time:{date:end,timezone:"Asia/Shanghai"}};
}
export type FeishuMutationGuard=()=>Promise<void>;
export async function createFeishuCalendarEvent(config:FeishuConfig,calendarId:string,input:FeishuCalendarEvent,beforeMutation?:FeishuMutationGuard){
 const query=input.idempotencyKey?`?idempotency_key=${encodeURIComponent(input.idempotencyKey)}`:'';
 const token=await tenantToken(config);await beforeMutation?.();
 const data=await json(`/open-apis/calendar/v4/calendars/${encodeURIComponent(calendarId)}/events${query}`,calendarEventBody(input,true),token);
 // Feishu nests the created event: data.event.event_id (a data.event_id fallback kept for compatibility).
 const nested=(data.data as Record<string,unknown>|undefined)?.event;
 const eventId=(nested&&typeof nested==="object"?String((nested as Record<string,unknown>).event_id??""):"")||String((data.data as Record<string,unknown>|undefined)?.event_id??"");
 if(!eventId)throw new FeishuError("EVENT_ID_MISSING");
 return {eventId};
}
export async function patchFeishuCalendarEvent(config:FeishuConfig,calendarId:string,eventId:string,input:FeishuCalendarEvent,beforeMutation?:FeishuMutationGuard){
 const token=await tenantToken(config),path=`/open-apis/calendar/v4/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}`;
 const body=calendarEventBody(input,false);
 if(input.attachments!==undefined){
  const result=await json(path,undefined,token);
  const event=(result.data as {event?:{attachments?:unknown}}|undefined)?.event;
  if(!event||typeof event!=="object")throw new FeishuError("CALENDAR_ATTACHMENTS_INVALID",true);
  const attachments=event.attachments??[];
  if(!Array.isArray(attachments)||attachments.some(row=>!row||typeof row.file_token!=="string"||!row.file_token))throw new FeishuError("CALENDAR_ATTACHMENTS_INVALID",true);
  const desired=new Set(input.attachments),present=new Set(attachments.map(row=>row.file_token));
  // PATCH applies attachment operations. The reserved upload prefix identifies our files;
  // never remove unmarked/manual files or attachments whose ownership cannot be read.
  body.attachments=[...attachments.filter(row=>typeof row.name==="string"&&row.name.startsWith(CALENDAR_ATTACHMENT_PREFIX)&&!desired.has(row.file_token))
   .map(row=>({file_token:row.file_token,is_deleted:true})),...[...desired].filter(file_token=>!present.has(file_token)).map(file_token=>({file_token}))];
 }
 await beforeMutation?.();
 await json(path,body,token,"PATCH");
}
export async function deleteFeishuCalendarEvent(config:FeishuConfig,calendarId:string,eventId:string,beforeMutation?:FeishuMutationGuard){
 const token=await tenantToken(config);await beforeMutation?.();
 await json(`/open-apis/calendar/v4/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}`,undefined,token,"DELETE");
}
export function feishuEventGone(error:unknown){return error instanceof FeishuError&&["HTTP_404","API_19002"].includes(error.code);}
/** Calendar media must be uploaded under the same calendar as its event. */
export async function uploadFeishuDriveFile(config:FeishuConfig,input:{calendarId:string;name:string;contentType:string;bytes:Uint8Array},beforeMutation?:FeishuMutationGuard):Promise<{fileToken:string}>{
 if(!input.calendarId?.trim())throw new FeishuError("CALENDAR_ID_MISSING");
 if(!input.bytes.length||input.bytes.length>20*1024*1024)throw new FeishuError("FILE_SIZE_INVALID");
 const token=await tenantToken(config);
 const name=CALENDAR_ATTACHMENT_PREFIX+(input.name.slice(0,250-CALENDAR_ATTACHMENT_PREFIX.length)||"attachment");
 const form=new FormData();
 form.append("file_name",name);
 form.append("parent_type","calendar");
 form.append("parent_node",input.calendarId);
 form.append("size",String(input.bytes.length));
 form.append("file",new Blob([input.bytes as BlobPart],{type:input.contentType||"application/octet-stream"}),name);
 await beforeMutation?.();
 let response:Response;
 try{response=await fetch(API+"/open-apis/drive/v1/medias/upload_all",{method:"POST",headers:{Authorization:`Bearer ${token}`},body:form,signal:AbortSignal.timeout(30000),redirect:"manual"});}
 catch{throw new FeishuError("NETWORK",true);}
 const data=await response.json().catch(()=>null) as Record<string,unknown>|null;
 if(!response.ok||!data||data.code!==undefined&&Number(data.code)!==0){
  const code=data?.code===undefined?NaN:Number(data.code);
  throw new FeishuError(Number.isFinite(code)?`API_${code}`:`HTTP_${response.status}`,response.status===429||response.status>=500||code===1061045);
 }
 const fileToken=(data.data as Record<string,unknown>|undefined)?.file_token;
 if(typeof fileToken!=="string"||!fileToken)throw new FeishuError("FILE_TOKEN_MISSING");
 return {fileToken};
}
async function calendarPages<T>(config:FeishuConfig,path:string,key:string,idType:FeishuPersonId['type']='open_id'):Promise<T[]>{
 const rows:T[]=[];let page="";const seen=new Set<string>();
 do{
  const result=await json(path+"?user_id_type="+idType+"&page_size=100"+(page?"&page_token="+encodeURIComponent(page):""),undefined,await tenantToken(config));
  const data=result.data as Record<string,unknown>|undefined;
  if(!data||!Array.isArray(data[key]))throw new FeishuError("CALENDAR_LIST_INVALID",true);
  rows.push(...data[key] as T[]);
  if(!data.has_more)break;
  page=String(data.page_token??"");
  if(!page||seen.has(page))throw new FeishuError("CALENDAR_PAGE_INVALID",true);
  seen.add(page);
 }while(page);
 return rows;
}
/** Only the organiser owns the aggregate calendar. Readers receive scoped event invitations. */
export async function secureFeishuCalendar(config:FeishuConfig,calendarId:string){
 const path=`/open-apis/calendar/v4/calendars/${encodeURIComponent(calendarId)}`;
 const acls=await calendarPages<{acl_id:string;role:string}>(config,path+"/acls","acls");
 for(const acl of acls)if(acl.role!=="owner")await json(path+"/acls/"+encodeURIComponent(acl.acl_id),undefined,await tenantToken(config),"DELETE");
}
type CalendarAttendee = {attendee_id:string;type?:string;user_id?:string;is_external?:boolean;is_organizer?:boolean;rsvp_status?:string};
type CalendarUserIdType = FeishuPersonId['type'];

function calendarUserId(attendee:CalendarAttendee, type:CalendarUserIdType) {
 if (attendee.type && attendee.type !== 'user') return undefined;
 // Feishu returns an open/union ID for external users even if a tenant user ID was requested.
 if (attendee.is_external && type === 'user_id') return undefined;
 return attendee.user_id;
}

/** An attendee_id is event-local and stable across the list API's user_id_type projections. */
export async function syncFeishuEventAttendees(config:FeishuConfig,calendarId:string,eventId:string,targets:readonly (string|FeishuPersonId)[],beforeMutation?:FeishuMutationGuard){
 const path=`/open-apis/calendar/v4/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}/attendees`;
 const desired=new Map<CalendarUserIdType,Set<string>>();
 for(const target of targets){
  const {type,id}=typeof target==='string'?{type:'open_id' as const,id:target}:target;
  if(!feishuPersonIdPatterns[type]?.test(id))throw new FeishuError('INVALID_ATTENDEE');
  if(!desired.has(type))desired.set(type,new Set());
  desired.get(type)!.add(id);
 }
 if(!desired.size)desired.set('open_id',new Set());
 async function roster(type:CalendarUserIdType){
  const rows=(await calendarPages<CalendarAttendee>(config,path,'items',type)).filter(attendee=>attendee.rsvp_status!=='removed');
  const byAttendeeId=new Map(rows.map(attendee=>[attendee.attendee_id,attendee]));
  if(byAttendeeId.size!==rows.length || rows.some(attendee=>typeof attendee.attendee_id!=='string'||!attendee.attendee_id)){
   throw new FeishuError('CALENDAR_LIST_INVALID',true);
  }
  return byAttendeeId;
 }
 const projections=await Promise.all([...desired.keys()].map(async type=>({type,attendees:await roster(type)})));
 const first=projections[0].attendees, keep=new Set<string>();
 const present=new Map<CalendarUserIdType,Set<string>>();
 // An inconsistent/paginating response cannot authorize removal of an attendee.
 for(const {type,attendees} of projections){
  if(attendees.size!==first.size || [...first.keys()].some(id=>!attendees.has(id)))throw new FeishuError('CALENDAR_LIST_CHANGED',true);
  const ids=new Set<string>();
  for(const [attendeeId,attendee] of attendees){
   if(attendee.is_organizer)keep.add(attendeeId);
   const userId=calendarUserId(attendee,type);
   if(userId){
    ids.add(userId);
    if(desired.get(type)!.has(userId))keep.add(attendeeId);
   }else if((!attendee.type || attendee.type==='user') && !attendee.is_external && !attendee.is_organizer && desired.get(type)!.size){
    throw new FeishuError('CALENDAR_LIST_INVALID',true);
   }
  }
  present.set(type,ids);
 }
 const remove=[...first.keys()].filter(id=>!keep.has(id));
 for(let i=0;i<remove.length;i+=100){
  const token=await tenantToken(config);await beforeMutation?.();
  await json(path+"/batch_delete?user_id_type=open_id",{attendee_ids:remove.slice(i,i+100),need_notification:false},token);
 }
 let added=0;
 const addedSlots=new Set<string>(),lastType=projections[projections.length-1].type;
 for(const [type,ids] of desired){
  let existing=present.get(type)!;
  if(addedSlots.size){
   const current=await roster(type);
   for(const slot of addedSlots){
    const attendee=current.get(slot);
    if(!attendee || (!calendarUserId(attendee,type) && !(attendee.is_external && type==='user_id'))){
     throw new FeishuError('CALENDAR_LIST_CHANGED',true);
    }
   }
   existing=new Set([...current.values()].map(attendee=>calendarUserId(attendee,type)).filter(id=>id!==undefined));
  }
  const missing=[...ids].filter(id=>!existing.has(id));
  for(let i=0;i<missing.length;i+=100)await addFeishuCalendarEventAttendees(config,calendarId,eventId,missing.slice(i,i+100),beforeMutation,type);
  added+=missing.length;
  // A just-added person can have another ID in the next batch. Wait until both lists show their event-local slot.
  if(missing.length && type!==lastType){
   const unconfirmed=new Set(missing);
   for(const attendee of (await roster(type)).values()){
    const id=calendarUserId(attendee,type);
    if(id && unconfirmed.delete(id))addedSlots.add(attendee.attendee_id);
   }
   if(unconfirmed.size)throw new FeishuError('CALENDAR_LIST_CHANGED',true);
  }
 }
 return {added};
}
/** Invitees are a separate call: the event body itself only carries the organiser's own view. */
export async function addFeishuCalendarEventAttendees(config:FeishuConfig,calendarId:string,eventId:string,ids:string[],beforeMutation?:FeishuMutationGuard,type:FeishuPersonId['type']='open_id'){
 if(!ids.length)return {added:0};
 const token=await tenantToken(config);await beforeMutation?.();
 await json(`/open-apis/calendar/v4/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}/attendees?user_id_type=${type}`,
  {attendees:ids.map(id=>({type:"user",user_id:id,is_optional:false})),need_notification:true},token);
 return {added:ids.length};
}
export async function exchangeFeishuIdentity(config:FeishuConfig,code:string):Promise<FeishuIdentity>{
 const data=await json("/open-apis/authen/v2/oauth/token",{grant_type:"authorization_code",client_id:config.appId,client_secret:config.appSecret,code,redirect_uri:config.origin+"/api/integrations/feishu/callback"});
 if(typeof data.access_token!=="string")throw new FeishuError("USER_TOKEN_MISSING");
 const result=await json("/open-apis/authen/v1/user_info",undefined,data.access_token);
 const user=result.data as Record<string,unknown>|undefined;
 if(!user||typeof user.open_id!=="string"||typeof user.tenant_key!=="string")throw new FeishuError("IDENTITY_MISSING");
 return {openId:user.open_id,tenantKey:user.tenant_key,name:typeof user.name==="string"?user.name.slice(0,100):"飞书账号",...stablePersonIds(user)};
}
/** Missing basic-directory scope is distinct from a deleted, inactive or mismatching user. */
export async function feishuDirectoryIdentity(config:FeishuConfig,person:FeishuPersonId,signal?:AbortSignal){
 if(!feishuPersonIdPatterns[person.type].test(person.id))return null;
 let result:Record<string,unknown>;
 try{
  result=await json(`/open-apis/contact/v3/users/${encodeURIComponent(person.id)}?user_id_type=${person.type}`,undefined,await tenantToken(config,signal),"GET",signal);
 }catch(error){
  if(error instanceof FeishuError&&error.code==="API_99991672")return undefined;
  if(error instanceof FeishuError&&!error.retryable)return null;
  throw error;
 }
 const user=(result.data as {user?:Record<string,unknown>}|undefined)?.user;
 if(!user||user[person.type]!==person.id||typeof user.open_id!=="string"||!feishuPersonIdPatterns.open_id.test(user.open_id))return null;
 const status=user.status as Record<string,unknown>|undefined;
 if(status&&(status.is_frozen||status.is_resigned||status.is_exited||status.is_unjoin||status.is_activated===false))return null;
 return {openId:user.open_id,...stablePersonIds(user)};
}
export type FeishuCardAction = {text:string;value:Record<string,string>;type?:'default'|'primary'|'danger'};
export type FeishuCardContent = {title:string;detail:string;detailLimit?:500|4000;path:string;buttonLabel?:string;actions?:ReadonlyArray<FeishuCardAction>;
 probationReturnForm?:{value:Record<string,string>};
 sections?:ReadonlyArray<{label:string;text:string}>;
 recommendationReplyForm?:{decision:'arrange_interview'|'not_suitable';value:Record<string,string>};
 decisionForm?:{value:Record<string,string>;decisionName:'decision';commentName:'comment';submitText:string};
 supplyRejectionForm?:{value:Record<string,string>;labels?:{reason:string;placeholder:string;confirm:string;quickReasons:string[]}};
 supplyFulfillmentForm?:{value:Record<string,string>;labels?:{choose:string;requested:string;quantity:string;placeholder:string;confirm:string};lines:ReadonlyArray<{id:string;itemName:string;quantity:number;unit:string}>}};
/** One-click reasons reuse the normal rejection action so there is no second submission contract. */
export const SUPPLY_REJECTION_QUICK_REASONS=['库存不足','重复申请','超出额度','物品已停用'] as const;
export type FeishuCard = FeishuCardContent & {uuid:string} & ({openId:string;recipient?:never}|{recipient:FeishuPersonId;openId?:never});
/** Optional app-level verification token shared by Feishu card callbacks and event subscriptions. */
export function feishuCallbackToken():string|null {
 return getRuntimeEnv("FEISHU_CALLBACK_TOKEN")?.trim()||null;
}
export type FeishuGroupWebhook = {url:string;secret:string;origin:string;groupId:string};
export type FeishuGroupCard = {uuid:string;title:string;detail:string;path:string};
/** Optional site-level Feishu custom group bot; dispatchers skip safely when unconfigured. */
export function feishuGroupWebhook():FeishuGroupWebhook|null {
 const url=getRuntimeEnv("FEISHU_GROUP_WEBHOOK_URL")?.trim(),secret=getRuntimeEnv("FEISHU_GROUP_WEBHOOK_SECRET")?.trim()??"";
 const origin=getRuntimeEnv("FORGE_PUBLIC_ORIGIN")?.trim();
 if(!url||!origin)return null;
 try{const u=new URL(url);if(u.protocol!=="https:"||u.username||u.password||u.search||u.hash||u.hostname!=="open.feishu.cn"||!u.pathname.startsWith("/open-apis/bot/v2/hook/"))return null;}catch{return null;}
 try{const o=new URL(origin);if(o.protocol!=="https:"||o.username||o.password||o.origin!==origin)return null;}catch{return null;}
 return {url,secret,origin,groupId:"ag_example"};
}
async function webhookJson(url:string,body:unknown){
 let response:Response;
 try{response=await fetch(url,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body),signal:AbortSignal.timeout(12000),redirect:"manual"});}
 catch{throw new FeishuError("NETWORK",true);}
 const data=await response.json().catch(()=>null) as Record<string,unknown>|null;
 const code=data?.code!==undefined?Number(data.code):data?.StatusCode!==undefined?Number(data.StatusCode):NaN;
 if(!response.ok||!data||code!==0)throw new FeishuError(`GROUP_${Number.isFinite(code)?code:`HTTP_${response.status}`}`,response.status===429||response.status>=500);
}
export async function sendFeishuGroupCard(input:FeishuGroupCard,hook:FeishuGroupWebhook){
 if(!input.path.startsWith("/")||input.path.startsWith("//"))throw new FeishuError("INVALID_LINK");
 const card={config:{wide_screen_mode:true},header:{title:{tag:"plain_text",content:input.title.slice(0,100)},template:"orange"},elements:[{tag:"div",text:{tag:"plain_text",content:input.detail.slice(0,500)}},{tag:"action",actions:[{tag:"button",text:{tag:"plain_text",content:"打开项目"},type:"default",url:hook.origin+input.path}]}]};
 const body:Record<string,unknown>={msg_type:"interactive",card};
 if(hook.secret){
  const timestamp=Math.floor(Date.now()/1000).toString();
  const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(timestamp+"\n"+hook.secret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
  body.timestamp=timestamp;
  body.sign=btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.sign("HMAC",key,new Uint8Array()))));
 }
 await webhookJson(hook.url,body);
}
function interactiveCard(title:string,detail:string,buttons:ReadonlyArray<{tag:"button";text:{tag:"plain_text";content:string};type:string;url?:string;value?:Record<string,string>}>,detailLimit:500|4000=500){
 return {config:{wide_screen_mode:true,update_multi:true},header:{title:{tag:"plain_text",content:title.slice(0,100)},template:"orange"},elements:[{tag:"div",text:{tag:"plain_text",content:detail.slice(0,detailLimit===4000?4000:500)}},...(buttons.length?[{tag:"action",actions:buttons}]:[])]};
}
export function buildFeishuCard(input:FeishuCardContent,config:FeishuConfig){
 if(!input.path.startsWith("/")||input.path.startsWith("//"))throw new FeishuError("INVALID_LINK");
 const buttons:[{tag:"button";text:{tag:"plain_text";content:string};type:string;url?:string;value?:Record<string,string>}]=[{tag:"button",text:{tag:"plain_text",content:(input.buttonLabel??"打开本站处理").slice(0,60)},type:"default",url:config.origin+input.path}];
 for(const action of input.actions??[])buttons.push({tag:"button",text:{tag:"plain_text",content:action.text.slice(0,60)},type:action.type??"primary",value:action.value});
 const card=interactiveCard(input.title,input.detail,buttons,input.detailLimit);
 if(input.probationReturnForm){
  return {...card,elements:[...card.elements,{tag:"form",name:"probation_goal_feedback",elements:[
   {tag:"input",name:"feedback",required:true,max_length:1000,label:{tag:"plain_text",content:"需要修改时填写意见"},label_position:"top",placeholder:{tag:"plain_text",content:"请指出需要调整的目标或验收标准"}},
   {tag:"button",name:"return_goal",action_type:"form_submit",type:"default",text:{tag:"plain_text",content:"退回主管修改"},value:input.probationReturnForm.value},
  ]}]};
 }
 if(input.supplyFulfillmentForm){
  const form=input.supplyFulfillmentForm;
  const cardWithForm={...card,elements:[...card.elements,{tag:'form',name:'supply_fulfillment',elements:[
   {tag:'select_static',name:'lineId',required:true,placeholder:{tag:'plain_text',content:form.labels?.choose??'选择要发放的物品'},options:form.lines.map(line=>({text:{tag:'plain_text',content:`${line.itemName} · ${form.labels?.requested??'申请'} ${line.quantity} ${line.unit}`},value:line.id}))},
   {tag:'input',name:'quantity',required:true,max_length:4,label:{tag:'plain_text',content:form.labels?.quantity??'实际发放数量'},label_position:'top',placeholder:{tag:'plain_text',content:form.labels?.placeholder??'例如申请 20、实际发放 12，则填写 12'}},
   {tag:'button',name:'submit_supply_fulfillment',action_type:'form_submit',text:{tag:'plain_text',content:form.labels?.confirm??'确认发放并退回剩余'},type:'primary',value:form.value},
  ]}]};
  if(new TextEncoder().encode(JSON.stringify(cardWithForm)).length>=16000)throw new FeishuError('CARD_TOO_LARGE');
  return cardWithForm;
 }
 if(input.sections){
  if(input.sections.length>12||input.sections.some(section=>!section.label||section.label.length>40||section.text.length>500))throw new FeishuError('INVALID_CARD_SECTIONS');
  card.elements.splice(1,0,...input.sections.map(section=>({tag:'div',text:{tag:'plain_text',content:section.label+'\n'+section.text}})));
  if(new TextEncoder().encode(JSON.stringify(card)).length>27000)throw new FeishuError('CARD_TOO_LARGE');
 }
 if(input.supplyRejectionForm){
  const labels=input.supplyRejectionForm.labels;
  const quick=(labels?.quickReasons??SUPPLY_REJECTION_QUICK_REASONS).map(reason=>({tag:'button' as const,text:{tag:'plain_text' as const,content:reason},type:'default',value:{...input.supplyRejectionForm!.value,reason}}));
  const cardWithForm={...card,elements:[...card.elements,{tag:'action' as const,actions:quick},{tag:'form' as const,name:'supply_rejection',elements:[
   {tag:'input' as const,name:'reason',required:true,max_length:300,label:{tag:'plain_text' as const,content:labels?.reason??'拒绝原因'},label_position:'top' as const,
    placeholder:{tag:'plain_text' as const,content:labels?.placeholder??'例如：库存不足，补货后请重新申请'}},
   {tag:'button' as const,name:'submit_supply_rejection',action_type:'form_submit' as const,text:{tag:'plain_text' as const,content:labels?.confirm??'确认拒绝'},type:'danger',value:input.supplyRejectionForm.value},
  ]}]};
  if(new TextEncoder().encode(JSON.stringify(cardWithForm)).length>=16000)throw new FeishuError('CARD_TOO_LARGE');
  return cardWithForm;
 }
 if(input.recommendationReplyForm){
  const form=input.recommendationReplyForm,interview=form.decision==='arrange_interview';
  return {...card,elements:[...card.elements,{tag:'form',name:'recommendation_reply',elements:[
   {tag:'input',name:interview?'availableTime':'reason',required:interview,max_length:500,
    label:{tag:'plain_text',content:interview?'方便时间':'简历不通过理由（选填）'},label_position:'top',
    placeholder:{tag:'plain_text',content:interview?'例如：周三或周四下午 14:00 至 17:00':'可填写不通过理由，也可直接提交'}},
   {tag:'button',name:'submit_recommendation_reply',action_type:'form_submit',text:{tag:'plain_text',content:interview?'提交回执':'确认简历不通过'},type:interview?'primary':'danger',value:form.value},
  ]}]};
 }
 if(!input.decisionForm)return card;
 const form=input.decisionForm;
 return {...card,elements:[...card.elements,{tag:'form',name:'recruitment_decision',elements:[
  {tag:'select_static',name:form.decisionName,required:true,placeholder:{tag:'plain_text',content:'请选择审批决定'},options:[
   {text:{tag:'plain_text',content:'通过'},value:'approved'},
   {text:{tag:'plain_text',content:'退回补充'},value:'returned'},
   {text:{tag:'plain_text',content:'拒绝'},value:'rejected'},
  ]},
  {tag:'input',name:form.commentName,max_length:2000,placeholder:{tag:'plain_text',content:'审批意见（退回或拒绝时必填）'}},
  {tag:'button',name:'submit_decision',action_type:'form_submit',text:{tag:'plain_text',content:form.submitText},type:'primary',value:form.value,
   confirm:{title:{tag:'plain_text',content:'确认审批决定'},text:{tag:'plain_text',content:'提交后将保存本次决定。通过仅授权当前版本发 Offer。'}}},
 ]}]};
}
export async function patchFeishuCard(messageId:string,input:FeishuCardContent,config:FeishuConfig){
 if(!/^om_[A-Za-z0-9_-]+$/u.test(messageId))throw new FeishuError("INVALID_MESSAGE_ID");
 await json(`/open-apis/im/v1/messages/${encodeURIComponent(messageId)}`,{content:JSON.stringify(buildFeishuCard(input,config))},await tenantToken(config),"PATCH");
}
export async function sendFeishuChatCard(input:FeishuGroupCard,chatId:string,config:FeishuConfig){
 if(!/^oc_[A-Za-z0-9_-]+$/u.test(chatId))throw new FeishuError("INVALID_CHAT_ID");
 const data=await json("/open-apis/im/v1/messages?receive_id_type=chat_id",{receive_id:chatId,msg_type:"interactive",content:JSON.stringify(buildFeishuCard(input,config)),uuid:input.uuid},await tenantToken(config));
 const id=(data.data as Record<string,unknown>|undefined)?.message_id;
 if(typeof id!=="string")throw new FeishuError("DELIVERY_UNKNOWN",true);
 return {messageId:id};
}
export async function sendFeishuCard(input:FeishuCard,config:FeishuConfig,beforeMutation?:FeishuMutationGuard){
 const card=buildFeishuCard(input,config);
 const recipient=input.recipient??{type:"open_id",id:input.openId};
 return sendFeishuNativeCard({recipient,uuid:input.uuid,card},config,beforeMutation);
}
export type NativeCardMessage = { recipient: FeishuPersonId; uuid: string; card: object };
export async function sendFeishuNativeCard(input: NativeCardMessage, config: FeishuConfig, beforeMutation?: FeishuMutationGuard) {
 const { recipient }=input;
 const body={receive_id:recipient.id,msg_type:"interactive",content:JSON.stringify(input.card),uuid:input.uuid};
 if(new TextEncoder().encode(JSON.stringify(body)).length>30000)throw new FeishuError('CARD_TOO_LARGE');
 const token=await tenantToken(config);await beforeMutation?.();
 let data: Record<string,unknown>;
 try { data=await json("/open-apis/im/v1/messages?receive_id_type="+recipient.type,body,token); }
 catch(error) {
  if(error instanceof FeishuError && /^HTTP_2\d\d$/u.test(error.code)) throw new FeishuError("DELIVERY_UNKNOWN",true);
  throw error;
 }
 const id=(data.data as Record<string,unknown>|undefined)?.message_id;
 if(typeof id!=="string")throw new FeishuError("DELIVERY_UNKNOWN",true);
 return {messageId:id};
}
/** IM resources are separate from calendar Drive media. Keep the returned key for retries. */
export async function uploadFeishuMessageFile(config:FeishuConfig,input:{name:string;contentType:string;bytes:Uint8Array},beforeMutation?:FeishuMutationGuard):Promise<{fileKey:string}>{
 if(!input.bytes.length||input.bytes.length>20*1024*1024)throw new FeishuError('FILE_SIZE_INVALID');
 if(!input.name.trim()||input.name.length>250||/[\\/\u0000-\u001f\u007f]/u.test(input.name))throw new FeishuError('FILE_NAME_INVALID');
 const token=await tenantToken(config),form=new FormData();form.append('file_type','stream');form.append('file_name',input.name);form.append('file',new Blob([input.bytes as BlobPart],{type:input.contentType||'application/octet-stream'}),input.name);
 await beforeMutation?.();let response:Response;
 try{response=await fetch(API+'/open-apis/im/v1/files',{method:'POST',headers:{Authorization:`Bearer ${token}`},body:form,signal:AbortSignal.timeout(30000),redirect:'manual'});}catch{throw new FeishuError('NETWORK',true);}
 const data=await response.json().catch(()=>null) as Record<string,unknown>|null;
 if(response.ok&&!data)throw new FeishuError('FILE_KEY_MISSING',true);
 if(!response.ok||!data||Number(data.code)!==0){const code=data?.code===undefined?NaN:Number(data.code);throw new FeishuError(Number.isFinite(code)?`API_${code}`:`HTTP_${response.status}`,response.status===429||response.status>=500||code===99991400||code===230020);}
 const key=(data.data as Record<string,unknown>|undefined)?.file_key;if(typeof key!=='string'||!/^file_[A-Za-z0-9_-]+$/u.test(key))throw new FeishuError('FILE_KEY_MISSING',true);return {fileKey:key};
}
export type FeishuFileMessage={uuid:string;fileKey:string} & ({openId:string;recipient?:never}|{recipient:FeishuPersonId;openId?:never});
export async function sendFeishuFile(input:FeishuFileMessage,config:FeishuConfig,beforeMutation?:FeishuMutationGuard):Promise<{messageId:string}>{
 const target=input.recipient??{type:'open_id',id:input.openId};
 if(!feishuPersonIdPatterns[target.type].test(target.id)||!/^file_[A-Za-z0-9_-]+$/u.test(input.fileKey)||!input.uuid||input.uuid.length>50)throw new FeishuError('INVALID_FILE_MESSAGE');
 const token=await tenantToken(config);await beforeMutation?.();let data:Record<string,unknown>;
 try{data=await json('/open-apis/im/v1/messages?receive_id_type='+target.type,{receive_id:target.id,msg_type:'file',content:JSON.stringify({file_key:input.fileKey}),uuid:input.uuid},token);}catch(error){if(error instanceof FeishuError&&/^HTTP_2\d\d$/u.test(error.code))throw new FeishuError('DELIVERY_UNKNOWN',true);throw error;}
 const id=(data.data as Record<string,unknown>|undefined)?.message_id;if(typeof id!=='string'||!/^om_[A-Za-z0-9_-]+$/u.test(id))throw new FeishuError('DELIVERY_UNKNOWN',true);return {messageId:id};
}
export type FeishuReplyContent = {
 title: string; detail: string; path: string;
 items?: ReadonlyArray<{ title: string; detail: string; path: string }>;
};
/** Reply inside an existing conversation, used by the bot command handler. */
export async function replyFeishuCard(messageId:string,input:FeishuReplyContent,config:FeishuConfig){
 function link(path:string,label:string) {
  if(!path.startsWith("/")||path.startsWith("//"))throw new FeishuError("INVALID_LINK");
  return {tag:"button" as const,text:{tag:"plain_text" as const,content:label},type:"default",url:config.origin+path};
 }
 const card=interactiveCard(input.title,input.detail,[link(input.path,"打开本站处理")]);
 const entries=input.items?.flatMap(item=>[
   {tag:"div",text:{tag:"plain_text",content:[item.title.slice(0,200),item.detail.slice(0,800)].filter(Boolean).join("\n")}},
   {tag:"action",actions:[link(item.path,"查看原单")]},
 ]);
 if(entries)card.elements.splice(1,0,...entries);
 const data=await json(`/open-apis/im/v1/messages/${encodeURIComponent(messageId)}/reply`,{msg_type:"interactive",content:JSON.stringify(card)},await tenantToken(config));
 const id=(data.data as Record<string,unknown>|undefined)?.message_id;
 if(typeof id!=="string")throw new FeishuError("REPLY_UNKNOWN",true);
 return {messageId:id};
}
/** HR supplies use their own app-scoped open IDs; never fall back to notification credentials. */
export function feishuHrSuppliesReturnConfig(config:FeishuConfig):FeishuConfig|null{
 const appId=getRuntimeEnv('FEISHU_HR_SUPPLIES_RETURN_APP_ID')?.trim(),appSecret=getRuntimeEnv('FEISHU_HR_SUPPLIES_RETURN_APP_SECRET')?.trim();
 return appId==='cli_example_hr'&&appSecret?{...config,appId,appSecret}:null;
}
export type FeishuText={openId:string;uuid:string;text:string};
export async function sendFeishuText(input:FeishuText,config:FeishuConfig,beforeMutation?:FeishuMutationGuard):Promise<{messageId:string}>{
 if(!/^ou_[A-Za-z0-9_-]+$/u.test(input.openId)||!/^\p{ASCII_Hex_Digit}{8}-\p{ASCII_Hex_Digit}{4}-4\p{ASCII_Hex_Digit}{3}-[89ab]\p{ASCII_Hex_Digit}{3}-\p{ASCII_Hex_Digit}{12}$/iu.test(input.uuid)||!input.text.trim()||input.text.length>2000)throw new FeishuError('INVALID_TEXT_MESSAGE');
 const token=await tenantToken(config);await beforeMutation?.();
 let data:Record<string,unknown>;
 try{data=await json('/open-apis/im/v1/messages?receive_id_type=open_id',{receive_id:input.openId,msg_type:'text',content:JSON.stringify({text:input.text}),uuid:input.uuid},token);}
 catch(error){if(error instanceof FeishuError&&/^HTTP_2\d\d$/u.test(error.code))throw new FeishuError('DELIVERY_UNKNOWN',true);throw error;}
 const id=(data.data as Record<string,unknown>|undefined)?.message_id;
 if(typeof id!=='string'||!/^om_[A-Za-z0-9_-]+$/u.test(id))throw new FeishuError('DELIVERY_UNKNOWN',true);
 return {messageId:id};
}
