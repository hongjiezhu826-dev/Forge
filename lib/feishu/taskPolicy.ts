export type NativeTaskSource = { itemType:string; sourceType:string; deletedAt:string; hasDeliverable:boolean; hasPerformanceLink:boolean };
export const ORDINARY_TASK_SOURCES = ['manual','project','project-action','cycle','import'] as const;
export function isNativeTaskEligible(item:NativeTaskSource):boolean {
 return item.itemType==='task' && !item.deletedAt && !item.hasDeliverable && !item.hasPerformanceLink && (ORDINARY_TASK_SOURCES as readonly string[]).includes(item.sourceType);
}
/** SQL alias a; shared by legacy actions, native sync and confirmation. */
export const ordinaryTaskPredicate = `a.item_type='task' AND a.deleted_at='' AND a.source_type IN ('manual','project','project-action','cycle','import')
 AND NOT EXISTS(SELECT 1 FROM project_deliverables d WHERE d.account_group_id=a.account_group_id AND d.task_id=a.id)
 AND NOT EXISTS(SELECT 1 FROM performance_action_links l WHERE l.account_group_id=a.account_group_id AND l.action_item_id=a.id)`;
export function mayRetryTaskCreate(firstSentAtMs:number,nowMs:number):boolean {
 return Number.isFinite(firstSentAtMs)&&Number.isFinite(nowMs)&&nowMs>=firstSentAtMs&&nowMs-firstSentAtMs<240000;
}
const EVENTS = new Set(['task_create','task_deleted','task_summary_update','task_desc_update','task_assignees_update','task_completed_update','task_followers_update','task_reminders_update','task_start_due_update']);
export function parseTaskHint(value:unknown):{guid:string;needsFetch:true}|null {
 if(!value||typeof value!=='object')return null;
 const v=value as Record<string,unknown>;
 return typeof v.task_guid==='string'&&/^[a-zA-Z0-9_-]{1,128}$/.test(v.task_guid)&&Array.isArray(v.event_types)&&v.event_types.some(e=>typeof e==='string'&&EVENTS.has(e))?{guid:v.task_guid,needsFetch:true}:null;
}
export function taskDue(value:string):{timestamp:string;is_all_day:boolean}|undefined {
 if(!value)return undefined;
 if(/^\d{4}-\d{2}-\d{2}$/.test(value)) {
  const utc=Date.parse(value); if(!Number.isFinite(utc)||new Date(utc).toISOString().slice(0,10)!==value)throw new Error('TASK_DATE_INVALID');
  return {timestamp:String(Date.parse(value+'T00:00:00+08:00')),is_all_day:true};
 }
 if(!/^\d{4}-\d{2}-\d{2}T.+(?:Z|[+-]\d{2}:\d{2})$/.test(value)||!Number.isFinite(Date.parse(value)))throw new Error('TASK_DATE_INVALID');
 return {timestamp:String(Date.parse(value)),is_all_day:false};
}
