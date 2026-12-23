import type { TenantScope } from '../accountGroupTypes';
import { FeishuError, feishuConfig, type FeishuConfig } from '../../lib/server/feishuClient';
import { checkOfferDefinitionCoverage, type OfferPreparationData, type OfferPreparationRequest } from '../../lib/recruitmentOffer/preparation';
import { readOfferApprovalDefinition } from '../../lib/server/feishuOfferApprovals';
import { getRuntimeEnv } from '../../app/runtimeEnv';
import { revalidateTenantScope } from '../../app/auth/accountGroupContext';
import { canExecuteApplication } from './repository/core';
import { DomainError, expectedHttpError } from '../../lib/server/httpErrors';

export type OfferPreparationDependencies = { config: FeishuConfig | null; approvalCode: string; readDefinition: typeof readOfferApprovalDefinition };
function preparationError(code: string, status: number, publicMessage: string): DomainError {
  return new DomainError({ code, status, publicMessage, reasonCode: code.toLowerCase() });
}

/** Read-only preparation: definitions do not authorize an offer or certify instance approval. */
export async function prepareOffer(db: D1Database, scope: TenantScope, input: OfferPreparationRequest, deps?: OfferPreparationDependencies): Promise<OfferPreparationData> {
  if (typeof input.applicationId !== 'string' || !input.applicationId.trim() || input.applicationId.length > 100 ||
    input.templateKind !== 'social' && input.templateKind !== 'campus') throw expectedHttpError('invalid_request');
  const applicationId = input.applicationId.trim();
  await revalidateTenantScope(db, scope);
  const actor = { accountGroup: scope, username: scope.actorUsername, userId: scope.actorUserId, role: scope.effectiveRole };
  const candidateFor = () => db.prepare(`SELECT c.name,c.email,c.phone FROM recruitment_applications a
    JOIN recruitment_candidates c ON c.account_group_id=a.account_group_id AND c.id=a.candidate_id AND c.deleted_at=''
    JOIN recruitment_requisitions r ON r.account_group_id=a.account_group_id AND r.id=a.requisition_id AND r.deleted_at=''
    WHERE a.account_group_id=? AND a.id=? AND a.deleted_at=''`)
    .bind(scope.accountGroupId, applicationId).first<OfferPreparationData['candidate']>();
  if (!await candidateFor()) throw expectedHttpError('resource_not_found');
  if (!await canExecuteApplication(db, actor, applicationId)) throw expectedHttpError('access_denied');
  const dependencies = deps ?? { config: feishuConfig(), approvalCode: getRuntimeEnv('FEISHU_OFFER_APPROVAL_CODE')?.trim() ?? '', readDefinition: readOfferApprovalDefinition };
  if (!dependencies.config || !dependencies.approvalCode) {
    throw preparationError('OFFER_PREPARATION_NOT_CONFIGURED', 503, '尚未配置飞书录用审批，请联系管理员完成审批连接。');
  }
  if (dependencies.config.groupId !== scope.accountGroupId) throw expectedHttpError('access_denied');
  let definition: Awaited<ReturnType<typeof readOfferApprovalDefinition>>;
  try {
    definition = await dependencies.readDefinition({ config: dependencies.config, currentScope: scope, approvalCode: dependencies.approvalCode });
  } catch (error) {
    if (!(error instanceof FeishuError)) throw error;
    if (error.code === 'OFFER_APPROVAL_DEFINITION_INACTIVE') {
      throw preparationError('OFFER_APPROVAL_DEFINITION_INACTIVE', 409, '飞书录用审批模板未启用，请管理员检查模板状态。');
    }
    throw preparationError('OFFER_APPROVAL_READ_FAILED', 502,
      error.code === 'API_99991672' ? '飞书应用缺少审批读取权限，请管理员开通并发布后重试。' : '无法读取已配置的飞书录用审批，请管理员检查审批编码、应用权限与连接。');
  }
  // Recheck live assignment and membership after the external request before disclosing candidate data.
  if (!await canExecuteApplication(db, actor, applicationId)) throw expectedHttpError('access_denied');
  const candidate = await candidateFor();
  if (!candidate) throw expectedHttpError('resource_not_found');
  const coverage = checkOfferDefinitionCoverage(input.templateKind, definition.fields);
  return { templateKind: input.templateKind,
    source: { approvalCode: definition.approvalCode, approvalName: definition.approvalName, status: definition.status },
    candidate, ...coverage, status: 'needs_configuration',
    message: '已检查录用审批模板。请核对缺失配置并补填招聘信息；尚未读取已通过的审批实例，也未生成或发送 Offer。' };
}
