import type { FeishuConfig } from '../server/feishuClient';
import {
  INTERVIEW_DECISION_LABELS, INTERVIEW_SCORE_SCALE, interviewEvaluationDimensions,
  type InterviewFeedbackEvaluation, type InterviewFeedbackMode,
} from './interviewEvaluation';

export const INTERVIEW_CARD_INPUT_MAX_LENGTH = 1000;

export type InterviewEvaluationCardDetails = {
  interviewId: string;
  applicationId: string;
  candidateName: string;
  positionTitle: string;
  roundNumber: number;
  roundName: string;
  scheduledAt: string;
};

type Recipient = { mode: InterviewFeedbackMode; reviewerRef: string };
type CardState = ({ kind: 'invite' } & Recipient) | ({ kind: 'form' } & Recipient)
  | { kind: 'submitted'; evaluation: InterviewFeedbackEvaluation | null; submittedAt: string };
type Action = 'interview-eval-open' | 'interview-eval-submit';
type Behavior = { type: 'callback'; value: { action: Action; interviewId: string; group: string; reviewerRef: string } }
  | { type: 'open_url'; default_url: string };
type Button = {
  tag: 'button'; type: 'primary' | 'default'; text: ReturnType<typeof plainText>; behaviors: [Behavior];
  name?: 'submit_interview_eval'; form_action_type?: 'submit';
};
type FormElement = {
  tag: 'form'; name: 'interview_evaluation';
  elements: Array<ReturnType<typeof markdown | typeof scoreField | typeof decisionField | typeof input> | Button>;
};

export type InterviewEvaluationCard = {
  schema: '2.0';
  config: { update_multi: true; enable_forward: false };
  header: { title: ReturnType<typeof plainText>; template: 'orange' | 'green' };
  body: { elements: Array<ReturnType<typeof paragraph | typeof buttonRow> | FormElement> };
};

const shanghaiTime = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});
const scores = [5, 4, 3, 2, 1] as const;

function plainText(content: string) {
  return { tag: 'plain_text' as const, content };
}

function paragraph(content: string) {
  return { tag: 'div' as const, text: plainText(content) };
}

function markdown(content: string) {
  return { tag: 'markdown' as const, content };
}

function button(content: string, behavior: Behavior, type: Button['type'] = 'default'): Button {
  return { tag: 'button', type, text: plainText(content), behaviors: [behavior] };
}

function buttonRow(...buttons: Button[]) {
  return { tag: 'column_set' as const, flex_mode: 'flow' as const,
    columns: buttons.map(item => ({ tag: 'column' as const, width: 'auto' as const, elements: [item] })) };
}

function scoreField(key: string) {
  return { tag: 'select_static' as const, name: `score_${key}`, required: true, width: 'fill' as const,
    placeholder: plainText('选择评分'), options: scores.map(score => ({
      text: plainText(`${score}分 · ${INTERVIEW_SCORE_SCALE[score].label}`), value: String(score),
    })) };
}

function input(name: string, required: boolean, placeholder: string) {
  return { tag: 'input' as const, name, required, width: 'fill' as const, max_length: INTERVIEW_CARD_INPUT_MAX_LENGTH,
    input_type: 'multiline_text' as const, rows: 2, placeholder: plainText(placeholder) };
}

function decisionField() {
  return { tag: 'select_static' as const, name: 'decision', required: true, width: 'fill' as const,
    placeholder: plainText('选择面试结论'), options: Object.entries(INTERVIEW_DECISION_LABELS).map(([value, label]) => ({
      text: plainText(label), value,
    })) };
}

function reasonExcerpt(reason: string) {
  const characters = [...reason.replace(/\s+/gu, ' ')];
  return characters.length <= 120 ? characters.join('') : characters.slice(0, 120).join('') + '…';
}

export function buildInterviewEvaluationCard(
  interview: InterviewEvaluationCardDetails,
  config: Pick<FeishuConfig, 'origin' | 'groupId'>,
  state: CardState,
): InterviewEvaluationCard {
  const { interviewId, applicationId, candidateName, positionTitle, roundNumber, roundName, scheduledAt } = interview;
  const path = `/recruitment?view=interviews&applicationId=${encodeURIComponent(applicationId)}&interviewId=${encodeURIComponent(interviewId)}&task=feedback`;
  const webLink = (label: string) => button(label, { type: 'open_url', default_url: config.origin + path });
  const callback = (action: Action, reviewerRef: string): Behavior => ({ type: 'callback', value: { action, interviewId, group: config.groupId, reviewerRef } });
  const decision = state.kind === 'submitted' ? state.evaluation?.mode === 'decision' || (!state.evaluation && roundNumber > 1) : state.mode === 'decision';
  const elements: InterviewEvaluationCard['body']['elements'] = [paragraph([
    `候选人：${candidateName}`, `应聘岗位：${positionTitle}`, `第 ${roundNumber} 轮 · ${roundName}`,
  ].join('\n'))];

  if (state.kind === 'invite') {
    elements.push(paragraph(`面试时间：${shanghaiTime.format(new Date(scheduledAt))}（北京时间）`));
  }
  if (state.kind === 'invite' && state.mode !== 'decision') {
    elements.push(paragraph('请评价' + interviewEvaluationDimensions(state.mode).map(({ label }) => label).join('、') + '。'),
      paragraph(scores.map(score => `${score}分=${INTERVIEW_SCORE_SCALE[score].label}`).join('，')));
    elements.push(buttonRow(button('开始打分', callback('interview-eval-open', state.reviewerRef), 'primary'),
      webLink('在 FORGE 网页填写')));
  } else if (state.kind !== 'submitted') {
    const submit = { ...button(decision ? '提交面试结论' : '提交面试评分', callback('interview-eval-submit', state.reviewerRef), 'primary'),
      name: 'submit_interview_eval' as const, form_action_type: 'submit' as const };
    const fields: FormElement['elements'] = [];
    if (decision) fields.push(decisionField(), input('reason', true, '填写面试结论的理由'));
    else {
      for (const { key, label } of interviewEvaluationDimensions(state.mode)) {
        fields.push(markdown(`**${label}**`), scoreField(key), input(`reason_${key}`, true, '填写打分理由'));
      }
      fields.push(input('summary', false, '补充意见（选填）'));
    }
    elements.push({ tag: 'form', name: 'interview_evaluation', elements: [...fields, submit] }, buttonRow(webLink('前往 FORGE 网页填写')));
  } else {
    const { evaluation, submittedAt } = state;
    if (evaluation?.mode === 'decision') {
      elements.push(paragraph('面试结论　' + INTERVIEW_DECISION_LABELS[evaluation.decision]),
        paragraph('理由　' + reasonExcerpt(evaluation.reason)));
    } else if (evaluation) {
      elements.push(paragraph(`均分 ${evaluation.averageScore.toFixed(1)} · ${evaluation.overallLabel}`),
        ...interviewEvaluationDimensions(evaluation.mode).map(({ key, label }) => {
          const { score, reason } = evaluation.dimensions[key]!;
          return paragraph(`${label} · ${score}分\n${reasonExcerpt(reason)}`);
        }));
    }
    elements.push(paragraph(`提交时间：${shanghaiTime.format(new Date(submittedAt))}（北京时间）`), buttonRow(webLink('查看面试记录')));
  }

  const submitted = state.kind === 'submitted';
  const card: InterviewEvaluationCard = {
    schema: '2.0', config: { update_multi: true, enable_forward: false },
    header: { title: plainText((decision ? '面试结论' : '面试评分') + (submitted ? '已提交' : '')), template: submitted ? 'green' : 'orange' },
    body: { elements },
  };
  if (new TextEncoder().encode(JSON.stringify(card)).length >= 28_000) {
    throw new RangeError('Interview evaluation card must be under 28000 UTF-8 bytes');
  }
  return card;
}
