import type { RecruitmentInterview, RecruitmentWorkspace } from './recruitmentTypes';

export function outstandingFeedbackMode(round: RecruitmentInterview) {
  return round.status === 'completed' && round.feedbackSubmitted === false ? round.feedbackMode ?? null : null;
}

export function feedbackLinkNotice(round: RecruitmentInterview) {
  if (round.status === 'cancelled') return '本轮面试已取消。';
  if (round.status !== 'completed') return '本轮面试尚未结束。';
  return round.feedbackSubmitted ? '你已提交本轮反馈，可在反馈记录中查看。' : '当前账号没有本轮反馈任务。';
}

export function isMyInterviewerRef(workspace: RecruitmentWorkspace, ref: string) {
  return ref.startsWith('feishu:') ? Boolean(workspace.interviewerAliases?.includes(ref)) : ref.toLowerCase() === workspace.username.toLowerCase();
}

export function interviewerName(workspace: RecruitmentWorkspace, round: RecruitmentInterview | undefined, ref: string) {
  if (ref.startsWith('feishu:')) return round?.directoryInterviewers?.[ref] || '面试官';
  return workspace.people.find(person=>person.username.toLowerCase() === ref.toLowerCase())?.displayName || ref;
}
