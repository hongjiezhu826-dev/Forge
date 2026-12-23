export const FEISHU_FEATURES = ['assistant', 'assistant-group', 'meeting-actions', 'recruitment-approval', 'task-center'] as const;
export type FeishuFeature = typeof FEISHU_FEATURES[number];
export type FeishuTaskSyncMode = 'off' | 'outbound' | 'confirm';
export type FeishuCapabilities = Record<FeishuFeature, boolean> & { taskSyncMode: FeishuTaskSyncMode };

export function readFeishuCapabilities(read: (name: string) => string | undefined): FeishuCapabilities {
  const enabled = (name: string) => ['true', '1'].includes(read(name)?.trim().toLowerCase() ?? '');
  const assistant = enabled('FEISHU_ASSISTANT_ENABLED');
  const mode = read('FEISHU_TASK_SYNC_MODE')?.trim();
  const taskSyncMode = mode === 'outbound' || mode === 'confirm' ? mode : 'off';
  return {
    assistant,
    'assistant-group': assistant && enabled('FEISHU_ASSISTANT_GROUP_ENABLED'),
    'meeting-actions': enabled('FEISHU_MEETING_ACTIONS_ENABLED'),
    'recruitment-approval': enabled('FEISHU_RECRUITMENT_APPROVAL_ENABLED'),
    'task-center': taskSyncMode !== 'off',
    taskSyncMode,
  };
}
