import type { FeishuActorContext } from '../lib/feishu/contracts';
import type { AssistantSourceRef } from '../lib/feishu/assistantContracts';
import { assistantSourceGuard } from './feishuAssistantSources';
export async function meetingKnowledgeGuard(db: D1Database, actor: FeishuActorContext, extraction: { id: string; background_refs: string }) {
  let refs: AssistantSourceRef[];
  try { refs = JSON.parse(extraction.background_refs); if (!Array.isArray(refs) || refs.some(ref => ref.kind !== 'knowledge')) throw new Error('invalid'); }
  catch { return { sql: '0', bindings: [] as (string | number)[] }; }
  const guard = await assistantSourceGuard(db, actor, refs);
  return { sql: `(${guard.sql}) AND EXISTS(SELECT 1 FROM project_meeting_extractions WHERE account_group_id=? AND id=? AND actor_user_id=? AND background_refs=?)`,
    bindings: [...guard.bindings, actor.scope.accountGroupId, extraction.id, actor.scope.actorUserId, extraction.background_refs] };
}
