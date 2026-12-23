import type { FeishuCardAction, FeishuCardContent } from '../server/feishuClient';
import type { RecommendationReply, RecommendationReplyDecision } from './recommendationTypes';

export type { RecommendationReplyDecision } from './recommendationTypes';
type Summary = { id: string; candidateName: string; positionTitle: string };

export function recommendationReplyActions(id: string, group: string): FeishuCardAction[] {
  return [
    { text: '安排面试', value: { action: 'recommendation-reply-open', recommendationId: id, group, decision: 'arrange_interview' } },
    { text: '简历不通过', type: 'danger', value: { action: 'recommendation-reply-open', recommendationId: id, group, decision: 'not_suitable' } },
  ];
}

export function recommendationReplyFormCard(summary: Summary, group: string, decision: RecommendationReplyDecision): FeishuCardContent {
  const choice = decision === 'arrange_interview' ? '安排面试' : '简历不通过\n提交后候选人将自动进入淘汰库。';
  return { title: 'FORGE · 简历筛选回执',
    detail: `候选人：${summary.candidateName}\n岗位：${summary.positionTitle}\n选择：${choice}`,
    path: `/recruitment/recommendations/${encodeURIComponent(summary.id)}`,
    actions: recommendationReplyActions(summary.id, group).filter(action => action.value.decision !== decision),
    recommendationReplyForm: { decision, value: { action: 'recommendation-reply-submit', recommendationId: summary.id, group, decision } },
  };
}

export function recommendationReplySavedCard(summary: Summary, reply: RecommendationReply, options?: { eliminated?: boolean }): FeishuCardContent {
  const interview = reply.decision === 'arrange_interview';
  const result = interview ? '安排面试'
    : options?.eliminated === true ? '简历不通过（已自动进入淘汰库）'
    : options?.eliminated === false ? '简历不通过（候选人已进入后续阶段，已记录回执）'
    : '简历不通过';
  return { title: 'FORGE · 简历筛选回执已提交',
    detail: `候选人：${summary.candidateName}\n岗位：${summary.positionTitle}\n结果：${result}`,
    sections: interview ? [{ label: '方便时间', text: reply.availableTime }]
      : [{ label: '不通过理由', text: reply.reason || '未填写' }],
    path: `/recruitment/recommendations/${encodeURIComponent(summary.id)}`,
  };
}
