import {
  ASSESSMENT_SOURCE,
  DEPARTMENT_REVIEW_SOURCE,
  OFFER_APPROVAL_SOURCE,
  OFFER_REVISION_SOURCE,
  OFFER_SEND_SOURCE,
} from "../../lib/operations/workItemPolicy";

const labels: Record<string, string> = {
  project: "项目任务",
  personal: "个人待办",
  manual: "手动创建",
  cycle: "周期工作",
  approval: "审批",
  message: "私聊",
  "knowledge-comment": "知识讨论",
  qualification_review_assignment: "任职资格评审",
  qualification_review_synthesis: "任职资格评审",
  qualification_review_decision: "任职资格评审",
  [DEPARTMENT_REVIEW_SOURCE]: "人才盘点",
  [ASSESSMENT_SOURCE]: "人才测评",
  [OFFER_APPROVAL_SOURCE]: "录用审批",
  [OFFER_SEND_SOURCE]: "录用通知书",
  [OFFER_REVISION_SOURCE]: "录用通知书",
};

export function workItemSourceLabel(source: string) {
  return labels[source] ?? (source || "手工创建");
}
