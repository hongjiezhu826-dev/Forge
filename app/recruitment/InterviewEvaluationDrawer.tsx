"use client";

import "./interview-evaluation.css";
import { ToneProgress } from "../../vendor/tone/ui/progress";
import { ReadableText } from "../components/ui/ReadableText";
import { useId, useRef, useState } from "react";
import { Check, ClipboardCheck } from "lucide-react";
import {
  INTERVIEW_DECISION_LABELS,
  INTERVIEW_REASON_MAX_LENGTH,
  INTERVIEW_SCORE_SCALE,
  interviewEvaluationDimensions,
  scoreLabel,
  type InterviewDecision,
  type InterviewDimensionKey,
  type InterviewFeedbackEvaluation,
  type InterviewFeedbackMode,
  type InterviewScoreValue,
} from "../../lib/recruitment/interviewEvaluation";
import { useDialogs } from "../components/DialogProvider";
import { Button } from "../components/ui/Button";
import { DialogPresence, Drawer, OverlayBody, OverlayFooter, OverlayHeader } from "../components/ui/Dialog";
import { Field } from "../components/ui/Field";
import { StatusTag } from "../components/ui/StatusTag";

const SCORE_CHOICES: readonly InterviewScoreValue[] = [1, 2, 3, 4, 5];

type DimensionDraft = {
  score: InterviewScoreValue | null;
  reason: string;
};

type EvaluationDraft = Record<InterviewDimensionKey, DimensionDraft>;

function emptyDraft(): EvaluationDraft {
  return {
    professional_ability: { score: null, reason: "" },
    experience_outcomes: { score: null, reason: "" },
    communication_collaboration: { score: null, reason: "" },
    stability_motivation: { score: null, reason: "" },
    culture_fit: { score: null, reason: "" },
  };
}

function scoreTone(score: InterviewScoreValue): "success" | "info" | "danger" {
  if (score >= 4) return "success";
  if (score === 3) return "info";
  return "danger";
}

const DECISIONS = Object.keys(INTERVIEW_DECISION_LABELS) as InterviewDecision[];

export function InterviewEvaluationDetails({ evaluation }: { evaluation: InterviewFeedbackEvaluation }) {
  if (evaluation.mode === 'decision') return <section className="ros-eval-detail__note">
    <h5>结论理由</h5><ReadableText text={evaluation.reason} />
  </section>;
  return (
    <div className="ros-eval-detail">
      <div className="ros-eval-detail__summary">
        <span className="ros-eval-detail__avg">综合均分 <strong>{evaluation.averageScore.toFixed(1)}</strong> / 5.0</span>
        <StatusTag status={scoreTone(evaluation.overallScore)}>
          {evaluation.overallScore}分 · {evaluation.overallLabel}
        </StatusTag>
      </div>
      <div className="ros-eval-detail__grid">
        {interviewEvaluationDimensions(evaluation.mode ?? 'legacy').map(({ key, label }) => {
          const item = evaluation.dimensions[key]!;
          return (
            <section className="ros-eval-detail__item" key={key}>
              <header>
                <h5>{label}</h5>
                <StatusTag status={scoreTone(item.score)}>
                  {item.score}分 · {scoreLabel(item.score)}
                </StatusTag>
              </header>
              <ReadableText text={item.reason} />
            </section>
          );
        })}
      </div>
      {evaluation.summary && (
        <section className="ros-eval-detail__note">
          <h5>补充意见与风险点</h5>
          <ReadableText text={evaluation.summary} />
        </section>
      )}
    </div>
  );
}

export function InterviewEvaluationDrawer({
  interviewId,
  mode,
  roundName,
  candidateName,
  position,
  recipient,
  act,
  busy,
  autoOpen,
  onActionClose,
}: {
  interviewId: string;
  mode: InterviewFeedbackMode;
  roundName: string;
  candidateName: string;
  position: string;
  recipient: string;
  act: (action: string, payload?: Record<string, unknown>, success?: string) => Promise<unknown>;
  busy: string;
  autoOpen?: boolean;
  onActionClose?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [draftSession, setDraftSession] = useState(0);
  const [draft, setDraft] = useState<EvaluationDraft>(emptyDraft);
  const [summary, setSummary] = useState("");
  const [decision, setDecision] = useState<InterviewDecision | ''>('');
  const [validationError, setValidationError] = useState("");
  const changed = useRef(false);
  const dialogs = useDialogs();
  const formId = useId();
  const disabled = Boolean(busy);
  const isDecision = mode === 'decision';
  const title = isDecision ? '填写面试结论' : '填写面试评估';
  const groupTitle = mode === 'hr' ? '人力资源专员评价' : '业务面试官评价';
  const expected = interviewEvaluationDimensions(mode);

  const scoredValues = expected
    .map(({ key }) => draft[key].score)
    .filter((value): value is InterviewScoreValue => value !== null);
  const scoredCount = scoredValues.length;
  const completedCount = expected.filter(({ key }) =>
    draft[key].score !== null && draft[key].reason.trim().length > 0,
  ).length;
  const liveAverage = scoredCount > 0 && scoredCount === expected.length
    ? Math.round((scoredValues.reduce((sum, score) => sum + score, 0) / scoredCount) * 10) / 10
    : null;
  const liveOverall = liveAverage !== null
    ? Math.min(5, Math.max(1, Math.round(liveAverage))) as InterviewScoreValue
    : null;

  function resetDraft() {
    changed.current = false;
    setDraft(emptyDraft());
    setSummary("");
    setDecision('');
    setValidationError("");
    setDraftSession((value) => value + 1);
  }

  async function close() {
    if (disabled) return;
    if (changed.current && !(await dialogs.confirm({
      title: "放弃未提交的面试评估？",
      description: "本次填写内容将清除。",
      confirmLabel: "放弃修改",
    }))) return;
    resetDraft();
    setOpen(false);
    onActionClose?.();
  }

  function setDimensionScore(key: InterviewDimensionKey, score: InterviewScoreValue) {
    changed.current = true;
    setValidationError("");
    setDraft((current) => ({ ...current, [key]: { ...current[key], score } }));
  }

  function setDimensionReason(key: InterviewDimensionKey, reason: string) {
    changed.current = true;
    setValidationError("");
    setDraft((current) => ({ ...current, [key]: { ...current[key], reason } }));
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (disabled) return;

    const dimensions: Partial<Record<InterviewDimensionKey, { score: InterviewScoreValue; reason: string }>> = {};
    for (const { key, label } of expected) {
      const entry = draft[key];
      if (entry.score === null) {
        event.currentTarget.querySelector<HTMLButtonElement>(`[data-dimension="${key}"] .ros-eval-score-btn`)?.focus();
        setValidationError(`请为「${label}」选择 1–5 分。`);
        return;
      }
      const trimmedReason = entry.reason.trim();
      if (!trimmedReason) {
        event.currentTarget.querySelector<HTMLTextAreaElement>(`[data-dimension="${key}"] textarea`)?.focus();
        setValidationError(`请填写「${label}」的打分理由。`);
        return;
      }
      if (trimmedReason.length > INTERVIEW_REASON_MAX_LENGTH) {
        setValidationError(`「${label}」的打分理由不能超过 ${INTERVIEW_REASON_MAX_LENGTH} 字。`);
        return;
      }
      dimensions[key] = { score: entry.score, reason: trimmedReason };
    }
    const trimmedSummary = summary.trim();
    if (isDecision && (!decision || !trimmedSummary)) {
      setValidationError(decision ? '请填写结论理由。' : '请选择面试结论。');
      return;
    }
    if (trimmedSummary.length > INTERVIEW_REASON_MAX_LENGTH) {
      setValidationError(`${isDecision ? '结论理由' : '补充意见与风险点'}不能超过 ${INTERVIEW_REASON_MAX_LENGTH} 字。`);
      return;
    }

    setValidationError("");
    const result = await act(
      "submit_feedback",
      {
        interviewId,
        evaluation: isDecision ? { decision, reason: trimmedSummary } : {
          dimensions,
          ...(trimmedSummary ? { summary: trimmedSummary } : {}),
        },
      },
      `面试${isDecision ? '结论' : '评估'}已保存，${recipient}可在本场查看。`,
    );
    if (result) {
      resetDraft();
      setOpen(false);
      onActionClose?.();
    }
  }

  return (
    <>
      <Button
        className="ros-interview-action"
        variant="primary"
        icon={<ClipboardCheck aria-hidden="true" size={16} />}
        disabled={disabled}
        onClick={() => setOpen(true)}
      >
        {title}
      </Button>
      <DialogPresence>
        {(open || autoOpen) && (
          <Drawer
            key={`${interviewId}:${draftSession}`}
            motion="smooth"
            open
            ariaLabel={title}
            className="ros-feedback-drawer"
            closeOnBackdrop={false}
            closeOnEscape={!disabled}
            onClose={() => void close()}
          >
            <OverlayHeader
              title={title}
              description={<span className="ros-eval-context">
                <strong>{candidateName}</strong><span>{roundName}</span>
                <span title={position}>{position}</span>
              </span>}
              onClose={() => void close()}
              closeDisabled={disabled}
            />
            <OverlayBody>
              <form id={formId} className="ros-feedback-form ros-eval-form" noValidate onSubmit={(event) => void handleSubmit(event)}>
                {isDecision ? <Field label="面试结论" required>
                  <select aria-label="面试结论" disabled={disabled} value={decision} onChange={event => {
                    changed.current = true;
                    setValidationError("");
                    setDecision(event.target.value as InterviewDecision | '');
                  }}>
                    <option value="">请选择结论</option>
                    {DECISIONS.map(value => <option key={value} value={value}>{INTERVIEW_DECISION_LABELS[value]}</option>)}
                  </select>
                </Field> : <div className="ros-eval-summary" role="status">
                  <div className="ros-eval-summary__progress">
                    <strong>评分标准</strong>
                    <span>已完成 {completedCount} / {expected.length} 项</span>
                    {liveAverage !== null && liveOverall !== null && (
                      <StatusTag status={scoreTone(liveOverall)}>
                        均分 {liveAverage.toFixed(1)} · {scoreLabel(liveOverall)}
                      </StatusTag>
                    )}
                  </div>
                  <ToneProgress value={completedCount} max={expected.length} size="sm" tone="neutral" ariaLabel="评估填写进度" />
                  <div className="ros-eval-summary__scale">
                    {SCORE_CHOICES.map(score => <span key={score}>{score}分 {INTERVIEW_SCORE_SCALE[score].label}</span>)}
                  </div>
                </div>}
                {validationError && <p className="ros-error" role="alert">{validationError}</p>}
                {!isDecision && <section className="ros-eval-dimensions" aria-label={groupTitle}>
                  <h3>{groupTitle}</h3>
                  {expected.map(({ key, label }, index) => {
                    const current = draft[key];
                    return (
                      <section className="ros-eval-dimension" data-dimension={key} key={key}>
                        <header className="ros-eval-dimension__head">
                          <h4>
                            <span>0{index + 1}</span>
                            {label}
                            <b aria-hidden="true">*</b>
                          </h4>
                          {current.score !== null && (
                            <StatusTag status={scoreTone(current.score)}>
                              {current.score}分 · {scoreLabel(current.score)}
                            </StatusTag>
                          )}
                        </header>
                        <div className="ros-eval-scale" role="group" aria-label={`${label}评分`}>
                          {SCORE_CHOICES.map((score) => (
                            <Button
                              key={score}
                              type="button"
                              size="small"
                              variant={current.score === score ? "primary" : "secondary"}
                              aria-label={score + "分 · " + INTERVIEW_SCORE_SCALE[score].label}
                              className="ros-eval-score-btn"
                              aria-pressed={current.score === score}
                              disabled={disabled}
                              onKeyDown={event => {
                                const index = SCORE_CHOICES.indexOf(score);
                                const to = event.key === "Home" ? 0 : event.key === "End" ? SCORE_CHOICES.length - 1
                                  : event.key === "ArrowLeft" ? Math.max(index - 1, 0)
                                  : event.key === "ArrowRight" ? Math.min(index + 1, SCORE_CHOICES.length - 1) : null;
                                if (to === null) return;
                                event.preventDefault();
                                event.currentTarget.parentElement!.querySelectorAll<HTMLButtonElement>(".ros-eval-score-btn")[to].focus();
                              }}
                              onClick={() => setDimensionScore(key, score)}
                            >
                              {score}分<span className="ros-eval-score-description"> · {INTERVIEW_SCORE_SCALE[score].label}</span>
                            </Button>
                          ))}
                        </div>
                        <Field label="打分理由" required>
                          <textarea
                            aria-label={`${label}打分理由`}
                            disabled={disabled}
                            maxLength={INTERVIEW_REASON_MAX_LENGTH}
                            placeholder="请写下支持这项评分的具体事例"
                            rows={2}
                            value={current.reason}
                            onChange={(event) => setDimensionReason(key, event.target.value)}
                          />
                        </Field>
                      </section>
                    );
                  })}
                </section>}
                <Field label={isDecision ? '结论理由' : '补充意见与风险点'} required={isDecision}>
                  <textarea
                    aria-label={isDecision ? '结论理由' : '补充意见与风险点'}
                    disabled={disabled}
                    maxLength={INTERVIEW_REASON_MAX_LENGTH}
                    rows={2}
                    value={summary}
                    onChange={(event) => {
                      changed.current = true;
                      setValidationError("");
                      setSummary(event.target.value);
                    }}
                  />
                </Field>
              </form>
            </OverlayBody>
            <OverlayFooter
              secondary={<Button disabled={disabled} onClick={() => void close()}>取消</Button>}
              primary={
                <Button icon={<Check size={16} />} variant="primary" loading={disabled} type="submit" form={formId}>
                  {isDecision ? '提交面试结论' : '提交面试评估'}
                </Button>
              }
            />
          </Drawer>
        )}
      </DialogPresence>
    </>
  );
}
