import {parseTaskHint} from '../lib/feishu/taskPolicy';
import {taskDigest} from './feishuTaskLinks';
export async function markTaskReconcile(db:D1Database,input:{appId:string;tenantKey:string;eventId:string;guid:string;eventTypes:string[]}):Promise<void>{
 if(!input.eventId||input.eventId.length>256||!parseTaskHint({task_guid:input.guid,event_types:input.eventTypes}))return;
 const row=await db.prepare("SELECT account_group_id,id FROM feishu_task_links WHERE app_id=? AND tenant_key=? AND remote_guid=? AND is_current=1").bind(input.appId,input.tenantKey,input.guid).first<{account_group_id:string;id:string}>();if(!row)return;
 const receipt='task-hint:'+await taskDigest([input.appId,input.tenantKey,input.eventId,input.guid]);
 await db.batch([db.prepare('INSERT INTO feishu_event_receipts(id,created_at) VALUES(?,?) ON CONFLICT DO NOTHING').bind(receipt,new Date().toISOString()),db.prepare('UPDATE feishu_task_links SET needs_reconcile=1,last_event_id=? WHERE account_group_id=? AND id=? AND changes()=1').bind(input.eventId,row.account_group_id,row.id)]);
}
