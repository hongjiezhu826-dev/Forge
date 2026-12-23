import { ordinaryTaskPredicate } from '../lib/feishu/taskPolicy';

/** Cards and task-center mutations use the same ordinary-task boundary. */
export const ordinaryFeishuTaskPredicate = ordinaryTaskPredicate.replaceAll('a.', 'forge_action_items.');

export async function isOrdinaryFeishuTask(db: D1Database, groupId: string, taskId: string) {
  return !!await db.prepare(`SELECT 1 FROM forge_action_items WHERE account_group_id=? AND id=? AND deleted_at='' AND ${ordinaryFeishuTaskPredicate}`)
    .bind(groupId, taskId).first();
}
