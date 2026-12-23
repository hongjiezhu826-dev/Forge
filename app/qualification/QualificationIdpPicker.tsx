"use client";

import { useMemo, useRef, useState } from "react";

import { ChoiceSelect } from "../components/ui/ChoiceSelect";
import { FormDialog } from "../components/ui/Dialog";
import type { QualificationReview } from "./types";

export type IdpPickerCandidate = {
  reviewId: string;
  employeeId: string;
  employeeName: string;
  department: string;
  position: string;
  conclusion: QualificationReview["conclusion"];
  targetLevel: string;
  updatedAt: string;
  strategyLabel: string;
  currentLevel: string;
  comparisonLevel: string;
};

const conclusionLabels: Record<QualificationReview["conclusion"], string> = {
  pending: "待确认",
  pass: "通过",
  conditional: "有条件通过",
  "not-pass": "暂不通过",
};

type QualificationIdpPickerProps = {
  candidates: IdpPickerCandidate[];
  initialReviewId?: string;
  open: boolean;
  onExitComplete?: () => void;
  onCancel: () => void;
  onConfirm: (reviewId: string) => void;
};

function formatUpdatedAt(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.valueOf())) return value || "—";
  return new Intl.DateTimeFormat("zh-CN", { year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}

export function QualificationIdpPicker({ candidates, initialReviewId = "", open, onCancel, onConfirm, onExitComplete }: QualificationIdpPickerProps) {
  const [selectedReviewId, setSelectedReviewId] = useState(initialReviewId);
  const selectRef = useRef<HTMLElement>(null);
  const selected = useMemo(
    () => candidates.find((candidate) => candidate.reviewId === selectedReviewId),
    [candidates, selectedReviewId],
  );

  function cancel() {
    setSelectedReviewId("");
    onCancel();
  }

  function confirm() {
    if (!selected) return;
    setSelectedReviewId("");
    onConfirm(selectedReviewId);
  }

  return (
    <FormDialog open={open} onExitComplete={onExitComplete} size="md" className="q-idp-picker-dialog"
      title="选择正式评审" description="仅显示已完成正式评审且尚未创建 IDP 的员工。"
      closeOnBackdrop={false} initialFocusRef={selectRef} onClose={cancel} formId="q-idp-picker-form"
      onSubmit={event => { event.preventDefault(); confirm(); }} submitLabel="开始生成 IDP" submitDisabled={!selected}>
      <label className="q-idp-picker-field">
        <span>已完成正式评审</span>
        <ChoiceSelect
          aria-label="已完成正式评审"
          onValueChange={setSelectedReviewId}
          placeholder="请选择员工与评审记录"
          triggerRef={(element) => { selectRef.current = element; }}
          value={selectedReviewId}
          options={[
            { value: "", label: "请选择员工与评审记录" },
            ...candidates.map((candidate) => ({
              value: candidate.reviewId,
              label: `${candidate.employeeName} · ${candidate.department} · ${candidate.targetLevel} · ${conclusionLabels[candidate.conclusion]}`,
            })),
          ]}
        />
      </label>
      {selected ? (
        <article className="q-idp-picker-preview">
          <header>
            <div>
              <span>已选评审</span>
              <h3>{selected.employeeName}</h3>
            </div>
            <strong>{conclusionLabels[selected.conclusion]}</strong>
          </header>
          <dl>
            <div><dt>组织 / 岗位</dt><dd>{selected.department} · {selected.position}</dd></div>
            <div><dt>申报等级</dt><dd>{selected.targetLevel}</dd></div>
            <div><dt>计划策略</dt><dd>{selected.strategyLabel} · {selected.currentLevel} → {selected.comparisonLevel}</dd></div>
            <div><dt>评审完成</dt><dd>{formatUpdatedAt(selected.updatedAt)}</dd></div>
          </dl>
        </article>
      ) : null}
    </FormDialog>
  );
}
