import {
  answeredQuestionsFor, LEGACY_ASSESSMENT_VERSION, LEGACY_QUESTIONS, narrativeQuestionsFor,
  RATING_OPTIONS, type AssessmentAnswers,
} from './contracts';
import {orderedBehaviorOptions} from './behaviorQuestions';

type AnswerRow = {
  kind: '背景' | '选择题' | '旧版选择题' | '开放题' | '追问';
  text: string;
  instruction?: string;
  answer: string;
  options?: readonly {label: string; value: number}[];
  selected?: number;
  version: string;
};

/** Use the wording and option labels that were in effect when the person answered. */
export function assessmentAnswerRows(answers: AssessmentAnswers, assessmentId: string): AnswerRow[] {
  const rows: AnswerRow[] = [];
  const version = answers.instrumentVersion;
  if (answers.context) rows.push({kind:'背景', text:'作答背景', answer:answers.context, version});
  for (const q of answeredQuestionsFor(answers)) {
    const selected = answers.ratings[q.id];
    rows.push({kind:'选择题', text:q.text, instruction:q.instruction, options:orderedBehaviorOptions(q,assessmentId), selected,
      answer:q.options.find(o => o.value === selected)?.label ?? '', version:answers.ratingVersions?.[q.id] ?? version});
  }
  if (answers.legacyRatings) {
    for (const q of LEGACY_QUESTIONS) {
      const selected = answers.legacyRatings[q.id];
      if (selected !== undefined) rows.push({kind:'旧版选择题', text:q.text, options:RATING_OPTIONS, selected,
        answer:RATING_OPTIONS.find(o => o.value === selected)!.label, version:LEGACY_ASSESSMENT_VERSION});
    }
  }
  for (const q of narrativeQuestionsFor(answers)) {
    rows.push({kind:'开放题', text:answers.questionTexts[q.id] ?? q.text, answer:answers[q.id], version});
    for (const f of answers.followUps) {
      if (f.parentId === q.id) rows.push({kind:'追问', text:f.question, answer:f.answer, version});
    }
  }
  return rows;
}
