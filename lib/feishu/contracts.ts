import type { TenantScope } from '../../db/accountGroupTypes';
import type { FeishuCardContent } from '../server/feishuClient';

export type FeishuActorContext = Readonly<{
  scope: TenantScope;
  bindingId: string;
  bindingUpdatedAt: string;
  appId: string;
  tenantKey: string;
  openId: string;
}>;

export type FeishuWorkInput = Readonly<{
  kind: 'assistant-query' | 'meeting-extract' | 'recruitment-decision' | 'task-reconcile';
  dedupeKey: string;
  resourceId: string;
  payload: Record<string, unknown>;
}>;

export type FeishuResultInput = Readonly<{
  workId: string;
  resourceId: string;
  target: { kind: 'p2p'; openId: string }
    | { kind: 'project-group'; chatId: string; projectId: string };
  purpose: 'ack' | 'result' | 'error';
  card: FeishuCardContent;
}>;
