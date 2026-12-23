import { getRuntimeEnv } from '../app/runtimeEnv';
import { readFeishuCapabilities } from '../lib/feishu/features';
import type { FeishuCardContent, FeishuConfig } from '../lib/server/feishuClient';
import { resolveFeishuActorScope } from './feishuActorScope';
import { isFeishuFeatureAllowed } from './feishuFeaturePolicy';
import { recruitmentApprovalCard } from './feishuRecruitmentApproval';
import { getOfferApproval } from './recruitment/offerApprovals';

export async function feishuRecruitmentTaskCard(db: D1Database, config: FeishuConfig, openId: string, userId: string,
  bindingId: string, taskId: string): Promise<FeishuCardContent | null> {
  const link = await db.prepare(`SELECT a.id FROM forge_action_items t JOIN forge_approvals a
    ON a.account_group_id=t.account_group_id AND a.id=t.source_id
    WHERE t.account_group_id=? AND t.id=? AND t.item_type='approval' AND t.source_type='approval' AND a.entity_type='recruitment-offer'`)
    .bind(config.groupId, taskId).first<{ id: string }>();
  if (!link) return null;
  const actor = await resolveFeishuActorScope(db, config, openId);
  if (!actor || actor.scope.actorUserId !== userId || actor.bindingId !== bindingId) return null;
  const view = await getOfferApproval(db, actor.scope, link.id);
  if (view.approverUserId !== userId) return null;
  const card = recruitmentApprovalCard(view);
  if (!view.canDecide || !await isFeishuFeatureAllowed(db, actor.scope, 'recruitment-approval', readFeishuCapabilities(getRuntimeEnv)['recruitment-approval'])) {
    delete card.decisionForm;
  }
  return card;
}
