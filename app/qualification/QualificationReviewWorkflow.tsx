"use client";

import { DateInput } from "../components/ui/DateInput";
import { ReadableText } from "../components/ui/ReadableText";
import { CardButton } from "../components/ui/CardButton";
import { tenantFetch as fetch } from "../../lib/client/tenantFetch";
import { DialogPresence, FormDialog } from "../components/ui/Dialog";
import { ChoiceSelect } from "../components/ui/ChoiceSelect";
import { QualificationCaseHeading } from "./QualificationCaseHeading";
import { QualificationPersonPicker, qualificationEmployeeOptions } from "./QualificationPersonPicker";
import { useOverlayQueryParam } from "../../lib/client/useOverlayQueryParam";
import {evidenceKey,evidenceReference,type ProbationEvidence} from '../../lib/probation/evidenceReference';
import {QualificationReviewDetail,LaunchProbationSource,reviewChoiceLabels} from './QualificationProbationSource';

import { Bot, ChevronDown, ChevronRight, ClipboardList, Plus, Search, Download, FileText, LoaderCircle, RefreshCw, ShieldAlert, ShieldCheck, Upload, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import {
  canArchiveQualificationReviewCase,
  canCancelQualificationReviewCase,
} from "../../db/qualificationReviewPolicy.mjs";
import type { AiRunView } from "../../features/ai/runTypes";
import { AiSurfaceLifecycle } from "../ai/AiSurfaceLifecycle";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { useDialogs } from "../components/DialogProvider";
import { useTransientToast } from "../components/ui/useTransientToast";
import { Button, IconButton } from "../components/ui/Button";
import { CeramicListSkeleton, ForgeSealMark, ForgeStampButton, HoverTrackList, MorphActionButton, OdometerNumber } from "../components/ui/motion/primitives";
import { m } from "motion/react";
import { FORGE_SPRINGS } from "../design-system/motionPresets";
import { useSiteMotion } from "../components/ui/Motion";
import { extractQualificationMaterial, uploadQualificationAttachment } from "./qualificationAttachmentUpload";
import { QualificationPageTitle } from "./QualificationPageTitle";
import { filterHrbpOptionsForEmployee, groupReviewerPool } from "./reviewerPoolGroups.mjs";
import {
  qualificationCriterionKind,
  qualificationRatingFromScore,
  qualificationScoreFromLegacyRating,
  scoreQualificationReview,
  type QualificationCriterionKind,
  type QualificationReviewScoreSummary,
} from "./reviewScoring";
import type {
  QualificationPreReviewSnapshot,
  QualificationReviewAssignment,
  QualificationReviewCase,
  QualificationReviewItemInput,
  QualificationReviewRecommendation,
  QualificationReviewerPoolMember,
  QualificationReviewWorkflowData,
  QualificationWorkflowPersonOption,
} from "./reviewWorkflowTypes";
import type { Material, Requirement, QualificationWorkspaceData } from "./types";

type Props = {
  initialEmployeeId?: string;
  onStandards?: () => void;
  onEmployees?: () => void;
  onWorkspaceChange?: (workspace: QualificationWorkspaceData) => void;
  recycleAction?: ReactNode;
  role: string;
  workspace: Pick<QualificationWorkspaceData, "employees" | "standards" | "idps">;
  standalone?: { caseId: string; workflow: QualificationReviewWorkflowData };
};

type AssignmentDraft = {
  reviewItems: QualificationReviewItemInput[];
  recommendation: QualificationReviewRecommendation | "pending";
  overallComment: string;
};

const recommendationLabels: Record<string, string> = {
  pending: "待形成建议",
  pass: "建议通过",
  conditional: "建议有条件通过",
  not_pass: "建议暂不通过",
};

const statusLabels: Record<string, string> = {
  awaiting_ai_pre_review: "待完成预评",
  awaiting_distribution: "待人力资源专员分发",
  in_review: "评审中",
  ready_for_synthesis: "待人力资源专员综合",
  recommended: "已反馈用人部门",
  completed: "用人部门已确认通过",
  rejected: "用人部门已确认不通过",
  assigned: "待评审",
  draft: "草稿",
  submitted: "已提交",
};

const reviewStages = [
  ["awaiting_ai_pre_review", "待预评"], ["awaiting_distribution", "待分发"], ["in_review", "独立评审"],
  ["ready_for_synthesis", "待综合"], ["recommended", "待部门确认"], ["completed", "确认通过"], ["rejected", "确认未通过"],
] as const;

const ratingOptions = [
  ["met", "满足"],
  ["partial", "部分满足"],
  ["gap", "未满足"],
  ["insufficient", "该项未找到直接证据"],
] as const;

const conclusionLabels: Record<QualificationPreReviewSnapshot["conclusion"], string> = {
  pending: "暂无法判断",
  pass: "建议通过",
  conditional: "建议有条件通过",
  "not-pass": "建议暂不通过",
};

const scoreOptions: Record<Exclude<QualificationCriterionKind, "key-difference">, Array<{ score: number; label: string }>> = {
  "key-capability": [
    { score: 3, label: "满足" },
    { score: 2, label: "基本满足" },
    { score: 1, label: "有差距" },
    { score: 0, label: "不满足" },
  ],
  "case-contribution": [
    { score: 2, label: "有效贡献" },
    { score: 1, label: "基础贡献" },
    { score: 0, label: "无贡献" },
  ],
  "organization-feedback": [
    { score: 0.5, label: "有价值" },
    { score: 0, label: "无价值" },
  ],
};

const criterionGroupCopy: Record<QualificationCriterionKind, { code: string; title: string; description: string }> = {
  "key-difference": { code: "01", title: "关键差异", description: "价值定位与关键产出用于判断边界，不参与计分。" },
  "key-capability": { code: "02", title: "关键能力", description: "逐项按 3 / 2 / 1 / 0 分评定，计入能力平均分。" },
  "case-contribution": { code: "03A", title: "案例经验", description: "逐项按有效、基础或无贡献评定，计入贡献平均分。" },
  "organization-feedback": { code: "03B", title: "组织回馈", description: "有价值加 0.5 分；总加分最高 0.5 分。" },
};

function lockedRequirements(item: QualificationReviewCase): Requirement[] {
  return item.standardSnapshot.levels
    ?.find((level) => level.level === item.targetLevel)?.requirements ?? [];
}

function reviewItemKind(item: QualificationReviewItemInput): QualificationCriterionKind {
  return qualificationCriterionKind({
    category: item.category,
    groupCode: item.groupCode,
    dimension: item.dimension,
    description: item.requirement,
  });
}

function scoreText(score: number | null | undefined, maxScore: number | null | undefined) {
  if (score === null || score === undefined || !Number.isFinite(score)) return "待评分";
  return maxScore === null || maxScore === undefined ? String(score) : `${score} / ${maxScore}`;
}

const aiStatusLabels: Record<string, string> = {
  met: "满足",
  partial: "基本满足",
  gap: "有差距",
  insufficient: "证据待补充",
};

type AiReferenceItem = QualificationPreReviewSnapshot["items"][number];

function findAiReference(
  snapshot: QualificationPreReviewSnapshot | null | undefined,
  reviewItem: QualificationReviewItemInput,
) {
  if (!snapshot) return null;
  const byRequirementId = snapshot.items.find((item) => item.requirementId === reviewItem.requirementId);
  if (byRequirementId) return byRequirementId;
  const byRequirementText = snapshot.items.find((item) => item.requirement === reviewItem.requirement);
  if (byRequirementText) return byRequirementText;
  return snapshot.items.find((item) => (
    item.dimension === reviewItem.dimension
    && (item.name || "") === (reviewItem.name || "")
  )) ?? null;
}

function aiReferenceScoreLabel(
  reference: AiReferenceItem,
  kind: QualificationCriterionKind,
) {
  if (kind === "key-difference" || reference.maxScore === 0) return "不计分";
  const score = reference.score === null || reference.score === undefined
    ? "待形成"
    : scoreText(reference.score, reference.maxScore);
  const status = aiStatusLabels[reference.finalStatus] || reference.finalStatus;
  return `AI 建议 ${score}${status ? ` · ${status}` : ""}`;
}

function scoreRecommendationText(summary: QualificationReviewScoreSummary) {
  if (!summary.complete || summary.totalScore === null) return "待完成评分";
  const result = recommendationLabels[summary.recommendation] || summary.recommendation;
  return summary.exceedsCurrentLevel ? `${result} · 超出当前等级` : result;
}

function materialHasReadableText(material: Material) {
  if (!material.objectKey) return false;
  if (material.analysisStatus === "ready") return true;
  if (material.analysisStatus === "unreadable") return false;
  return Boolean(material.excerpt?.trim());
}

type QualificationReviewQueueGroup = {
  centerId: string;
  centerName: string;
  departments: Array<{
    departmentId: string;
    departmentName: string;
    cases: QualificationReviewCase[];
  }>;
};

function groupReviewCasesByOrganization(cases: QualificationReviewCase[]): QualificationReviewQueueGroup[] {
  const centers = new Map<string, QualificationReviewQueueGroup>();
  for (const item of cases) {
    const centerId = item.centerId || item.centerName || "unassigned-center";
    const center = centers.get(centerId) ?? {
      centerId,
      centerName: item.centerName || "未归属中心",
      departments: [],
    };
    const departmentId = item.departmentId || item.departmentName || "unassigned-department";
    let department = center.departments.find((candidate) => candidate.departmentId === departmentId);
    if (!department) {
      department = {
        departmentId,
        departmentName: item.departmentName || "未归属部门",
        cases: [],
      };
      center.departments.push(department);
    }
    department.cases.push(item);
    centers.set(centerId, center);
  }
  return [...centers.values()];
}

export function QualificationGenerationProvenance({ source }: {
  source: "provider" | "rules-fallback";
}) {
  return <span className={`q-ai-provenance ${source === "rules-fallback" ? "is-rules" : "is-provider"}`}>
    {source === "provider" ? "AI 生成 · 待审核" : "规则生成 · 待审核"}
  </span>;
}

function QualificationPreReviewReference({ snapshot }: {
  snapshot: NonNullable<QualificationReviewCase["aiPreReviewSnapshot"]>;
}) {
  const [collapsed, setCollapsed] = useState(false);
  const completedAt = snapshot.completedAt
    ? new Date(snapshot.completedAt).toLocaleString("zh-CN", { hour12: false })
    : "时间待确认";
  const { mode } = snapshot;
  const auditedOverride = mode === "audited-override";
  const conclusion = auditedOverride ? "人工审计跳过" : conclusionLabels[snapshot.conclusion] || snapshot.conclusion;
  return (
    <section aria-label="AI 预评参考" className="qr-ai-reference">
      <header>
        <CardButton aria-expanded={!collapsed} className="qr-ai-reference-toggle" onClick={() => setCollapsed((value) => !value)}>
          <span className="qr-ai-reference-title">
            <Bot aria-hidden="true" size={17} />
            <span>
              <span className="qr-ai-reference-label">AI 预评参考</span>
              <span className="qr-ai-reference-summary">
                <strong data-conclusion={auditedOverride ? undefined : snapshot.conclusion}>{conclusion}</strong>
                {!auditedOverride && <small>{snapshot.gaps.length} 项差距</small>}
              </span>
            </span>
          </span>
          {!auditedOverride && <QualificationGenerationProvenance source={mode} />}
          {collapsed ? <ChevronRight aria-hidden="true" size={16} /> : <ChevronDown aria-hidden="true" size={16} />}
        </CardButton>
      </header>
      {!collapsed && (auditedOverride ? (
        <div className="qr-ai-override">
          <ShieldAlert size={18} />
          <div><b>本案例未取得完整 AI 预评</b><p>{snapshot.overrideReason}</p><small>{snapshot.overriddenBy || "经办人待确认"} · {completedAt}</small></div>
        </div>
      ) : (
        <>
          <div className="qr-ai-summary">
            <div><span>AI 参考总分</span><b>{snapshot.scoreSummary?.totalScore === null || snapshot.scoreSummary?.totalScore === undefined ? "待形成" : `${snapshot.scoreSummary.totalScore.toFixed(1)} / 5.0`}</b></div>
            <div><span>能力平均</span><b>{snapshot.scoreSummary?.capabilityAverage ?? "—"}</b></div>
            <div><span>贡献平均 / 回馈加分</span><b>{snapshot.scoreSummary?.contributionAverage ?? "—"} / +{snapshot.scoreSummary?.organizationBonus ?? 0}</b></div>
            <div><span>完成时间</span><b>{completedAt}</b></div>
          </div>
          <div className="qr-ai-items">
            {snapshot.items.map((item) => <article key={item.id}>
              <header><div><span>{item.name || item.dimension}{item.name ? <small> · {item.dimension}</small> : null}</span><b>{item.maxScore === 0 || item.category === "key-difference" ? "不计分" : item.score !== undefined ? scoreText(item.score, item.maxScore) : ratingOptions.find(([value]) => value === item.finalStatus)?.[1] || item.finalStatus}</b></div><ReadableText text={item.requirement} /></header>
              <dl><div><dt>证据</dt><dd><ReadableText text={item.evidence} /></dd></div><div><dt>说明</dt><dd><ReadableText text={item.note} /></dd></div></dl>
            </article>)}
          </div>
          <div className="qr-ai-findings">
            <div><b>优势参考</b>{snapshot.strengths.length ? <ul>{snapshot.strengths.map((value) => <li key={value}>{value}</li>)}</ul> : <p>暂无明确优势项。</p>}</div>
            <div><b>差距参考</b>{snapshot.gaps.length ? <ul>{snapshot.gaps.map((value) => <li key={value}>{value}</li>)}</ul> : <p>暂无明确差距项。</p>}</div>
          </div>
          {snapshot.calibrationNote ? <p className="qr-ai-calibration">{snapshot.calibrationNote}</p> : null}
        </>
      ))}
    </section>
  );
}

function fileSizeLabel(size: number) {
  if (size >= 1024 * 1024) return `${(size / (1024 * 1024)).toFixed(size >= 10 * 1024 * 1024 ? 0 : 1)} MB`;
  return `${Math.max(1, Math.round(size / 1024))} KB`;
}

function QualificationReviewMaterials({ item }: { item: QualificationReviewCase }) {
  const employeeMaterials = item.employeeSnapshot.materials ?? [];
  const standardMaterials = item.standardSnapshot.attachments ?? [];
  const renderMaterial = (material: typeof employeeMaterials[number], kind: "原始认证材料" | "评审标准附件") => (
    <article key={`${kind}:${material.id}`}>
      <FileText size={16} />
      <div><b>{material.name}</b><small>{fileSizeLabel(material.size)} · {kind} · {materialHasReadableText(material) ? `正文可读 ${material.extractedChars ? `${material.extractedChars} 字` : ""}`.trim() : "原件可下载，正文未解析"}</small></div>
      {material.objectKey ? <a
        aria-label={`下载${kind}：${material.name}`}
        href={`/api/qualification/files?key=${encodeURIComponent(material.objectKey)}`}
      ><Download size={14} />下载原件</a> : <span>未保留可下载原件</span>}
    </article>
  );
  return (
    <section aria-label="认证提交材料" className="qr-review-materials">
      <header><div><FileText size={17} /><div><b>认证提交材料（原始文件）</b></div></div><em>{employeeMaterials.length} 份材料</em></header>
      <div className="qr-review-material-group">
        <b>员工本次提交</b>
        {employeeMaterials.length ? <div>{employeeMaterials.map((material) => renderMaterial(material, "原始认证材料"))}</div> : <p>本次案例未附员工认证材料。</p>}
      </div>
      {standardMaterials.length ? <div className="qr-review-material-group is-standard"><b>评审标准附件</b><div>{standardMaterials.map((material) => renderMaterial(material, "评审标准附件"))}</div></div> : null}
    </section>
  );
}

function QualificationPreReviewGate({
  busy,
  materialsReady,
  onOverride,
  onStart,
  run,
}: {
  busy: boolean;
  materialsReady: boolean;
  onOverride: () => void;
  onStart: () => void;
  run?: AiRunView;
}) {
  const locking = run?.status === "succeeded";
  const active = Boolean(run && (["queued", "running", "canceling"].includes(run.status) || locking));
  const failed = run?.status === "failed";
  const canceled = run?.status === "canceled";
  const statusTitle = locking
    ? "正在锁定 AI 预评结果"
    : active
      ? "正在生成 AI 预评"
      : failed
        ? "AI 预评未完成"
        : canceled
          ? "AI 预评已取消"
          : "等待启动 AI 预评";
  return (
    <section aria-label="AI 预评处理" className={`qr-ai-gate${failed || canceled ? " is-error" : active ? " is-running" : ""}`}>
      <header><div><Bot size={18} /><div><b>{statusTitle}</b></div></div></header>
      {run?.error?.reason ? <p className="qr-ai-run-error">{run.error.reason}</p> : null}
      {!materialsReady ? <p className="qr-ai-run-error">请先上传并锁定至少一份正文可解析的认证材料；仅有原件、没有可读正文时不会启动 AI 预评。</p> : null}
      {!active ? <div className="qr-ai-gate-actions">
        <Button variant="primary" disabled={busy || !materialsReady} onClick={onStart} type="button">{failed || canceled ? <><RefreshCw size={15} />重试 AI 预评</> : <><Bot size={15} />启动 AI 预评</>}</Button>
        <Button variant="secondary" className="secondary" disabled={busy || !materialsReady} onClick={onOverride} type="button"><ShieldAlert size={15} />审计跳过 AI 预评</Button>
      </div> : null}
    </section>
  );
}

async function readError(response: Response) {
  const body = await response.json().catch(() => ({})) as { error?: string };
  return body.error || "操作失败，请稍后重试。";
}

function dateAfter(days: number) {
  const value = new Date();
  value.setDate(value.getDate() + days);
  const pad = (part: number) => String(part).padStart(2, "0");
  return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`;
}

function requirementsForAssignment(
  assignment: QualificationReviewAssignment,
  workspaceCase: QualificationReviewWorkflowData["cases"][number],
) {
  const requirements = lockedRequirements(workspaceCase);
  const current = new Map(assignment.reviewItems.map((item) => [item.requirementId, item]));
  return requirements.map((requirement) => {
    const existing = current.get(requirement.id);
    const kind = qualificationCriterionKind(requirement);
    const legacyScore = existing?.score ?? qualificationScoreFromLegacyRating(kind, existing?.rating);
    return {
      requirementId: requirement.id,
      category: requirement.category,
      groupCode: requirement.groupCode,
      dimension: requirement.dimension,
      name: requirement.name,
      requirement: requirement.description,
      score: legacyScore ?? null,
      rating: existing?.rating ?? "unrated" as const,
      comment: existing?.comment ?? "",
    };
  });
}

function mergeAssignmentDrafts(
  current: Record<string, AssignmentDraft>,
  workflow: QualificationReviewWorkflowData,
) {
  const next = { ...current };
  for (const item of workflow.cases) {
    for (const assignment of item.assignments) {
      if (!next[assignment.id]) {
        next[assignment.id] = {
          reviewItems: requirementsForAssignment(assignment, item),
          recommendation: assignment.recommendation,
          overallComment: assignment.overallComment,
        };
      }
    }
  }
  return next;
}

function ManagerScoreSummary({
  summary,
  sealText,
  sealVisible = false,
  sealAnimated = false,
}: {
  summary: QualificationReviewScoreSummary;
  sealText?: string;
  sealVisible?: boolean;
  sealAnimated?: boolean;
}) {
  const { reducedMotion } = useSiteMotion();
  const ratio = summary.totalScore === null ? 0 : Math.max(0, Math.min(1, summary.totalScore / 5));
  const tone = summary.totalScore === null
    ? "neutral"
    : summary.totalScore >= 3
      ? "success"
      : summary.totalScore >= 2.5
        ? "warning"
        : "danger";
  return (
    <section aria-label="评委评分汇总" className="qr-manager-score-summary" data-score-tone={tone}>
      <header>
        <div className="qr-manager-score-heading"><h4>评委评分汇总</h4><b>{scoreRecommendationText(summary)}</b></div>
        <ForgeSealMark
          visible={sealVisible}
          animated={sealAnimated}
          text={sealText ?? "已评定 · 已提交"}
          className="qr-manager-score-seal"
        />
        <strong>{summary.totalScore === null ? "—" : <OdometerNumber value={summary.totalScore} decimals={1} />} <small>/ 5.0</small></strong>
      </header>
      <div className="qr-score-meter" aria-hidden="true">
        <div className="qr-score-meter__track">
          <m.div
            className="qr-score-meter__fill"
            data-tone={tone}
            initial={false}
            animate={{ scaleX: ratio }}
            transition={reducedMotion ? { duration: 0 } : FORGE_SPRINGS.expressive}
          />
          <span className="qr-score-meter__mark qr-score-meter__mark--cond" />
          <span className="qr-score-meter__mark qr-score-meter__mark--pass" />
          <span className="qr-score-meter__mark qr-score-meter__mark--exceed" />
        </div>
      </div>
      <div>
        <span><small>关键能力平均</small><b>{summary.capabilityAverage ?? "—"}</b></span>
        <span><small>案例贡献平均</small><b>{summary.contributionAverage ?? "—"}</b></span>
        <span><small>组织回馈加分</small><b>+{summary.organizationBonus}</b></span>
        <span><small>核心得分</small><b>{summary.coreScore ?? "—"}</b></span>
      </div>
      <p>2.5 分以下不通过 · 2.5–3.0 分有条件通过 · 超过 3 分通过 · 4 分及以上标记为超出当前等级</p>
    </section>
  );
}

function ManagerAiReference({
  reviewItem,
  snapshot,
}: {
  reviewItem: QualificationReviewItemInput;
  snapshot: QualificationPreReviewSnapshot | null;
}) {
  const reference = findAiReference(snapshot, reviewItem);
  const kind = reviewItemKind(reviewItem);
  return (
    <aside aria-label={`${reviewItem.name || reviewItem.dimension} AI 参考`} className={`qr-item-ai-reference${reference ? "" : " is-empty"}`}>
      <header>
        <span className="qr-item-ai-reference-title"><Bot size={14} /><span><b>AI 参考</b></span></span>
        <strong>{reference ? aiReferenceScoreLabel(reference, kind) : "AI 参考待生成"}</strong>
      </header>
      {reference ? <div className="qr-item-ai-reference-body">
        <div><span>证据摘要</span><ReadableText text={reference.evidence || "未提供可引用的材料摘要。"} /></div>
        <div><span>AI 说明</span><ReadableText text={reference.note || "—"} /></div>
      </div> : <p className="qr-item-ai-reference-empty">暂无 AI 参考</p>}
    </aside>
  );
}

function managerSubmissionValidation(
  draft: AssignmentDraft,
  summary: QualificationReviewScoreSummary,
) {
  const missingScoreIds = new Set(summary.missingRequirementIds);
  const invalidScoreIds = new Set(summary.invalidRequirementIds);
  const issues: string[] = [];
  if (missingScoreIds.size) issues.push(`${missingScoreIds.size} 项未评分`);
  if (invalidScoreIds.size) issues.push(`${invalidScoreIds.size} 项评分无效`);
  if (!summary.complete && !missingScoreIds.size && !invalidScoreIds.size) {
    issues.push("评分结构缺少关键能力或关键贡献项");
  }
  return {
    firstScoreRequirementId: [...missingScoreIds, ...invalidScoreIds][0] ?? null,
    message: issues.length ? `评审尚未完成：${issues.join("、")}。` : "",
    ready: summary.complete,
  };
}

function ManagerAssessmentForm({
  assignment,
  busy,
  draft,
  aiPreReviewSnapshot,
  requirements,
  onChange,
  onSave,
  onSubmit,
  onStampComplete,
  submittedSeal,
}: {
  assignment: QualificationReviewAssignment;
  busy: boolean;
  draft: AssignmentDraft;
  aiPreReviewSnapshot: QualificationPreReviewSnapshot | null;
  requirements: Requirement[];
  onChange: (draft: AssignmentDraft) => void;
  onSave: (draft: AssignmentDraft) => Promise<void> | void;
  onSubmit: (draft: AssignmentDraft) => Promise<boolean>;
  onStampComplete: () => void;
  submittedSeal: boolean;
}) {
  const dialogs = useDialogs();
  const formRef = useRef<HTMLDivElement>(null);
  const summary = scoreQualificationReview(draft.reviewItems, requirements);
  const grouped = new Map<QualificationCriterionKind, QualificationReviewItemInput[]>();
  for (const kind of Object.keys(criterionGroupCopy) as QualificationCriterionKind[]) grouped.set(kind, []);
  for (const item of draft.reviewItems) {
    const kind = reviewItemKind(item);
    grouped.set(kind, [...(grouped.get(kind) ?? []), item]);
  }
  const updateItem = (requirementId: string, update: Partial<QualificationReviewItemInput>) => {
    onChange({
      ...draft,
      reviewItems: draft.reviewItems.map((item) => item.requirementId === requirementId ? { ...item, ...update } : item),
    });
  };
  const submission = managerSubmissionValidation(draft, summary);
  const focusIncompleteControl = () => {
    const target = submission.firstScoreRequirementId
      ? formRef.current?.querySelector<HTMLInputElement>(`[data-review-requirement-id="${submission.firstScoreRequirementId}"] input[type="radio"]`)
      : null;
    target?.focus();
    if (target && typeof target.scrollIntoView === "function") {
      target.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  };
  const validateBeforeSubmit = () => {
    if (busy) return false;
    if (!submission.ready) {
      dialogs.notify(submission.message, "warning");
      focusIncompleteControl();
      return false;
    }
    return true;
  };
  const submitAssessment = () => {
    return onSubmit({ ...draft, recommendation: summary.recommendation });
  };
  const submitLabel = summary.complete && summary.recommendation === "pass"
    ? "长按提交通过"
    : "长按提交评审";
  const submitSealText = summary.recommendation === "pass" ? "建议通过 · 已评" : "已评定 · 已提交";

  return (
    <div className="qr-assessment-form" ref={formRef} data-qualification-case-task tabIndex={-1}>
      {(Object.keys(criterionGroupCopy) as QualificationCriterionKind[]).map((kind) => {
        const items = grouped.get(kind) ?? [];
        if (!items.length) return null;
        const copy = criterionGroupCopy[kind];
        return <section className={`qr-score-group is-${kind}`} key={kind}>
          <header><em>{copy.code}</em><div><b>{copy.title}</b><span>{copy.description}</span></div></header>
          <div>{items.map((reviewItem) => <article className="qr-score-item" data-review-requirement-id={reviewItem.requirementId} key={reviewItem.requirementId}>
            <div className="qr-score-item-copy">
              <header><span>{reviewItem.name || reviewItem.dimension}</span>{reviewItem.name ? <small>{reviewItem.dimension}</small> : null}<ReadableText text={reviewItem.requirement} /></header>
              <ManagerAiReference reviewItem={reviewItem} snapshot={aiPreReviewSnapshot} />
            </div>
            <div className="qr-score-item-controls">
              {kind === "key-difference" ? <div className="qr-no-score"><b>不计分</b><span>请说明岗位价值定位或关键产出边界是否成立。</span></div> : <fieldset>
                <legend>经理独立评分</legend>
                <div className="qr-score-options">{scoreOptions[kind].map((option) => <label key={option.score}>
                  <input
                    checked={reviewItem.score === option.score}
                    name={`${assignment.id}:${reviewItem.requirementId}`}
                    onChange={() => updateItem(reviewItem.requirementId, {
                      score: option.score,
                      rating: qualificationRatingFromScore(kind, option.score),
                    })}
                    type="radio"
                    value={option.score}
                  />
                  <span><b>{option.score}</b><small>{option.label}</small></span>
                </label>)}</div>
              </fieldset>}
              <label className="qr-score-comment"><span>判断依据</span><textarea
                aria-label={`${reviewItem.dimension}判断依据`}
                onChange={(event) => updateItem(reviewItem.requirementId, { comment: event.target.value })}
                placeholder={kind === "key-difference" ? "说明价值定位或关键产出差异" : "结合原始材料说明评分依据；不要求复述 AI 结论"}
                value={reviewItem.comment}
              /></label>
            </div>
          </article>)}</div>
        </section>;
      })}
      <ManagerScoreSummary summary={summary} sealVisible={submittedSeal} sealAnimated={submittedSeal} sealText={submitSealText} />
      <label className="qr-overall-comment"><span>总体意见</span><textarea value={draft.overallComment} onChange={(event) => onChange({ ...draft, overallComment: event.target.value })} placeholder="综合说明优势、差距及结论依据" /></label>
      <div className="qr-form-actions">
        <MorphActionButton
          variant="secondary"
          className="secondary"
          disabled={busy}
          loadingLabel="保存中…"
          successLabel="草稿已存"
          errorLabel="保存失败"
          onAction={() => onSave({ ...draft, recommendation: summary.recommendation })}
        >
          保存草稿
        </MorphActionButton>
        <ForgeStampButton
          label={submitLabel}
          ariaLabel="提交评审"
          stampedLabel="已落章提交"
          sealText={summary.complete && summary.recommendation === "pass" ? "过" : "评"}
          holdDurationMs={800}
          loading={busy}
          disabled={busy}
          beforeCharge={validateBeforeSubmit}
          onStampComplete={onStampComplete}
          onConfirm={submitAssessment}
        />
      </div>
    </div>
  );
}

function SubmittedManagerAssessment({ assignment, sealAnimated }: { assignment: QualificationReviewAssignment; sealAnimated: boolean }) {
  return <div className="qr-submission">
    <ManagerScoreSummary
      summary={assignment.scoreSummary}
      sealVisible
      sealAnimated={sealAnimated}
      sealText={assignment.recommendation === "pass" ? "建议通过 · 已评" : "已完成评审"}
    />
    <section aria-label="评委总体意见" className="qr-submission-opinion">
      <h4>评委总体意见</h4>
      <ReadableText text={assignment.overallComment.trim() || "无补充意见"} />
    </section>
    {assignment.reviewItems.length > 0 && <ul aria-label="评分明细" className="qr-submission-items">
      {assignment.reviewItems.map((reviewItem) => {
        const kind = reviewItemKind(reviewItem);
        const maxScore = kind === "key-capability" ? 3 : kind === "case-contribution" ? 2 : kind === "organization-feedback" ? 0.5 : 0;
        const result = kind === "key-difference"
          ? "不计分"
          : reviewItem.score === null || reviewItem.score === undefined
            ? ratingOptions.find(([value]) => value === reviewItem.rating)?.[1] || reviewItem.rating
            : scoreText(reviewItem.score, maxScore);
        return <li key={reviewItem.requirementId}>
          <b>{reviewItem.name || reviewItem.dimension}</b>
          <span className="qr-submission-score" data-unscored={kind === "key-difference" || undefined}>{result}</span>
          {reviewItem.comment.trim() && <div className="qr-submission-comment"><strong>评语</strong><ReadableText text={reviewItem.comment} /></div>}
        </li>;
      })}
    </ul>}
  </div>;
}

function initialReviewSelection(workspace: Props["workspace"], initialEmployeeId: string) {
  const employee = workspace.employees.find((item) => item.id === initialEmployeeId);
  if (!employee) return { employeeId: "", standardId: "", targetLevel: "" };
  const published = workspace.standards.filter(item => item.status === "published");
  const sameJob = published.filter(item => Boolean(employee.centerId && employee.departmentId) &&
    item.centerId === employee.centerId && item.departmentId === employee.departmentId && item.position.trim() === employee.position.trim());
  const general = published.filter(item => item.sequenceCode === "P" && !item.centerId && !item.departmentId);
  const standard = sameJob.length===1 ? sameJob[0] : !sameJob.length && general.length===1 ? general[0] : undefined;
  return {
    employeeId: employee.id,
    standardId: standard?.id ?? "",
    targetLevel: standard?.levels.some((item) => item.level === employee.targetLevel) ? employee.targetLevel : "",
  };
}

export function QualificationReviewWorkflow({ initialEmployeeId = "", onStandards, onEmployees, onWorkspaceChange, recycleAction, role, workspace, standalone }: Props) {
  const dialogs = useDialogs();
  const [data, setData] = useState<QualificationReviewWorkflowData | null>(standalone?.workflow ?? null);
  const { value: reviewId, open: openReview, close: closeReview } = useOverlayQueryParam("reviewId");
  const focusTask = useRef(false);
  const taskFocus = useRef<HTMLElement>(null);
  const setDetailContent = useCallback((node: HTMLDivElement | null) => {
    if (node && focusTask.current) {
      taskFocus.current = node.querySelector<HTMLElement>("[data-qualification-case-task]");
      focusTask.current = false;
    } else if (!node) taskFocus.current = null;
  }, []);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  useTransientToast(error, "error", { key: "qualification-review-workflow-error" });
  useTransientToast(notice, "success", { key: "qualification-review-workflow-notice" });
  const [initialSelection] = useState(() => initialReviewSelection(workspace, initialEmployeeId));
  const [employeeId, setEmployeeId] = useState(initialSelection.employeeId);
  const [standardId, setStandardId] = useState(initialSelection.standardId);
  const [targetLevel, setTargetLevel] = useState(initialSelection.targetLevel);
  const [hrbpUserId, setHrbpUserId] = useState("");
  const [launchFiles, setLaunchFiles] = useState<File[]>([]);
  const [chosenEvidence,setChosenEvidence]=useState<{target:string;source:ProbationEvidence}|null>(null);
  const [launchError,setLaunchError]=useState("");
  const launchLock=useRef(false);
  const launchAttempt=useRef<{key:string;requestId:string;caseId?:string;uploaded:Set<File>;objectKeys:Map<File,string>}|null>(null);
  const [launchOpen, setLaunchOpen] = useState(Boolean(initialEmployeeId));
  const [queueQuery, setQueueQuery] = useState("");
  const [queueStage, setQueueStage] = useState("");
  const [launchProgress, setLaunchProgress] = useState("");
  const [caseFiles, setCaseFiles] = useState<Record<string, File[]>>({});
  const [caseUploadProgress, setCaseUploadProgress] = useState<Record<string, string>>({});
  const [collapsedQueueCenters, setCollapsedQueueCenters] = useState<Set<string>>(() => new Set());
  const [collapsedQueueDepartments, setCollapsedQueueDepartments] = useState<Set<string>>(() => new Set());
  const [collapsedDispatchCenters, setCollapsedDispatchCenters] = useState<Set<string>>(() => new Set());
  const [cancelTarget, setCancelTarget] = useState<QualificationReviewCase | null>(null);
  const [dispatch, setDispatch] = useState<Record<string, { reviewerUserIds: string[]; dueAt: string }>>({});
  const [assignmentDrafts, setAssignmentDrafts] = useState<Record<string, AssignmentDraft>>(() => standalone ? mergeAssignmentDrafts({}, standalone.workflow) : {});
  const [synthesis, setSynthesis] = useState<Record<string, { recommendation: QualificationReviewRecommendation | "pending"; synthesisNote: string; feedbackNote: string }>>({});
  const [decisionNotes, setDecisionNotes] = useState<Record<string, string>>({});
  const [fallbackReasons, setFallbackReasons] = useState<Record<string, string>>({});
  const [decidedSeals, setDecidedSeals] = useState<Record<string, boolean>>({});
  const [submittedAssignmentId, setSubmittedAssignmentId] = useState<string>();
  const [aiRuns, setAiRuns] = useState<Record<string, AiRunView | undefined>>({});
  const [aiStartSignals, setAiStartSignals] = useState<Record<string, number>>({});

  const selectedEmployee = workspace.employees.find((item) => item.id === employeeId);
  const publishedStandards = workspace.standards.filter((item) => item.status === "published");
  const selectedStandard = publishedStandards.find((item) => item.id === standardId);
  const evidenceTarget=selectedEmployee?.employeeRecordId && selectedStandard ? {
    qualificationEmployeeId:selectedEmployee.id,employeeRecordId:selectedEmployee.employeeRecordId,
    standardId:selectedStandard.id,standardVersion:selectedStandard.version,
  } : null;
  const evidenceTargetKey=evidenceTarget ? JSON.stringify(evidenceTarget) : "";
  const launchEvidence=chosenEvidence?.target===evidenceTargetKey ? chosenEvidence.source : null;
  function applyWorkflow(workflow: QualificationReviewWorkflowData) {
    setData(workflow);
    setAssignmentDrafts((current) => mergeAssignmentDrafts(current, workflow));
  }

  async function loadWorkflow() {
    const response = await fetch("/api/qualification/review-workflow", { cache: "no-store" });
    if (!response.ok) throw new Error(await readError(response));
    const body = await response.json() as { workflow: QualificationReviewWorkflowData };
    applyWorkflow(body.workflow);
    return body.workflow;
  }

  const standaloneCaseId = standalone?.caseId;
  useEffect(() => {
    if (standaloneCaseId) return;
    let mounted = true;
    fetch("/api/qualification/review-workflow", { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error(await readError(response));
        return response.json() as Promise<{ workflow: QualificationReviewWorkflowData }>;
      })
      .then((body) => {
        if (!mounted) return;
        applyWorkflow(body.workflow);
      })
      .catch((reason: unknown) => {
        if (mounted) setError(reason instanceof Error ? reason.message : "正式评审工作台加载失败。");
      });
    return () => { mounted = false; };
  }, [standaloneCaseId]);

  async function refreshDecidedWorkspace(onChange: NonNullable<Props["onWorkspaceChange"]>) {
    try {
      const response = await fetch("/api/qualification", { cache: "no-store" });
      if (response.ok) {
        const body = await response.json() as { workspace?: QualificationWorkspaceData };
        if (body.workspace) onChange(body.workspace);
      }
    } catch {
      // The decision is committed. A later tab visit can reload the workspace projection.
    }
  }

  async function post(
    action: string,
    input: Record<string, unknown>,
    successMessage: string,
    options: { rethrow?: boolean; revealCaseId?: string } = {},
  ) {
    setBusy(`${action}:${String(input.caseId ?? input.assignmentId ?? input.reviewerUserId ?? "global")}`);
    setError("");
    setNotice("");
    let projectionRefresh: Promise<void> | undefined;
    try {
      const response = await fetch("/api/qualification/review-workflow", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, ...input }),
      });
      if (!response.ok) {
        const message = await readError(response);
        if (action==="attach_probation_evidence" && response.status===409) await loadWorkflow();
        throw new Error(message);
      }
      const body = await response.json() as { workflow: QualificationReviewWorkflowData };
      setData(body.workflow);
      setAssignmentDrafts((current) => mergeAssignmentDrafts(current, body.workflow));
      if (action === "decide" && onWorkspaceChange) {
        projectionRefresh = refreshDecidedWorkspace(onWorkspaceChange);
      }
      setNotice(successMessage);
      window.dispatchEvent(new Event("qualification-reviews-updated"));
      return body.workflow;
    } catch (reason) {
      if (options.revealCaseId && !standaloneCaseId) openReview(options.revealCaseId);
      setError(reason instanceof Error ? reason.message : "操作失败，请稍后重试。");
      if (options.rethrow) throw reason;
      return null;
    } finally {
      if (projectionRefresh) void projectionRefresh.then(() => setBusy(""));
      else setBusy("");
    }
  }

  async function launchFormalReview() {
    if (launchLock.current || !selectedEmployee || !selectedStandard || !evidenceTarget || !targetLevel) return;
    if (!selectedEmployee.materials?.some(materialHasReadableText) && !launchFiles.length && !launchEvidence) {
      setLaunchError("请先选择已验收的试用成果，或上传本次认证材料。");
      return;
    }
    const key=JSON.stringify([evidenceTargetKey,targetLevel,hrbpUserId,launchEvidence ? evidenceKey(launchEvidence) : null]);
    const attempt=launchAttempt.current?.key===key ? launchAttempt.current
      : {key,requestId:crypto.randomUUID(),caseId:"",uploaded:new Set<File>(),objectKeys:new Map<File,string>()};
    launchAttempt.current=attempt;
    launchLock.current=true;
    setBusy("create_case:launch");
    setError("");setLaunchError("");setNotice("");
    setLaunchProgress("正在创建并锁定评审案例…");
    try {
      const knownIds=new Set(data?.cases.map(item=>item.id));
      const response=await fetch("/api/qualification/review-workflow",{
        method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({action:"create_case",...evidenceTarget,targetLevel,hrbpUserId,launchRequestId:attempt.requestId,
          ...(launchEvidence ? {probationEvidence:evidenceReference(launchEvidence)} : {})}),
      });
      if (!response.ok) throw new Error(await readError(response));
      const {workflow}=await response.json() as {workflow:QualificationReviewWorkflowData};
      applyWorkflow(workflow);
      const receipt=workflow.createdCaseId || attempt.caseId;
      const matching=workflow.cases.filter(item=>item.qualificationEmployeeId===employeeId && item.employeeRecordId===evidenceTarget.employeeRecordId
        && item.standardId===standardId && item.standardVersion===selectedStandard.version && item.targetLevel===targetLevel
        && (receipt ? item.id===receipt : !knownIds.has(item.id)));
      if (matching.length!==1) throw new Error("未能定位本次评审，请保留草稿并重新核对。");
      const createdCase=matching[0];
      attempt.caseId=createdCase.id;
      if (createdCase.status==="awaiting_ai_pre_review" && !createdCase.aiRunKey && !createdCase.aiPreReviewStarted) {
        const intendedSource = launchEvidence ? evidenceKey(launchEvidence) : "";
        const verifySource=(item:QualificationReviewCase)=>{
          if ((item.probationEvidence ? evidenceKey(item.probationEvidence) : "")!==intendedSource) {
            throw new Error("原案例的成果引用已变化，请在该案例中核对后继续。");
          }
        };
        verifySource(createdCase);
        const unreadableNames:string[]=[];
        for (const [index,file] of launchFiles.entries()) {
          const objectKey=attempt.objectKeys.get(file);
          const saved=objectKey && createdCase.employeeSnapshot.materials?.find(material=>material.objectKey===objectKey);
          if (saved) {
            if (!materialHasReadableText(saved)) unreadableNames.push(file.name);
            continue;
          }
          if (attempt.uploaded.has(file)) continue;
          setLaunchProgress(`正在读取 ${file.name}（${index+1}/${launchFiles.length}）…`);
          const extraction=await extractQualificationMaterial(file);
          const uploaded=await uploadQualificationAttachment(file,"review_case",createdCase.id,extraction.material.content,
            progress=>setLaunchProgress(`正在上传 ${file.name}（${index+1}/${launchFiles.length}）· ${progress}%`),
            key=>attempt.objectKeys.set(file,key));
          attempt.uploaded.add(file);
          if (!extraction.extracted || !materialHasReadableText(uploaded)) unreadableNames.push(file.name);
        }
        const readyWorkflow=launchFiles.length ? await loadWorkflow() : workflow;
        const readyCase=readyWorkflow.cases.find(item=>item.id===createdCase.id);
        if (!readyCase) throw new Error("本次评审已不在当前权限范围。");
        verifySource(readyCase);
        if (readyCase.employeeSnapshot.materials?.some(materialHasReadableText)) {
          if (!readyCase.aiPreReviewStarted && !readyCase.aiRunKey && readyCase.status==="awaiting_ai_pre_review") startAiPreReview(readyCase.id);
          setNotice(unreadableNames.length ? `案例已创建。${unreadableNames.join("、")} 的正文未解析，已用其余可读材料请求 AI 预评。`
            : `正式评审案例已创建，${readyCase.employeeSnapshot.materials.length} 份材料已锁定。预评进度见本案例。`);
        } else if (launchEvidence && !launchFiles.length && readyCase.probationEvidence) {
          setNotice("案例已创建并引用试用成果。补充可读认证材料后可启动 AI 预评。");
        } else {
          throw new Error("原件已上传，但正文未解析，AI 预评未启动。请改用可提取文本的 PDF、Office 或文本文件后重试。");
        }
      } else setNotice("本次评审已启动，已定位到原案例。");
      setEmployeeId("");setStandardId("");setTargetLevel("");setHrbpUserId("");
      setChosenEvidence(null);setLaunchFiles([]);setLaunchOpen(false);setQueueQuery("");setQueueStage("");
      launchAttempt.current=null;
      openReview(createdCase.id);
      window.dispatchEvent(new Event("qualification-reviews-updated"));
    } catch (reason) {
      const message=reason instanceof Error ? reason.message : "正式评审未完成，请稍后重试。";
      setError(message);setLaunchError(message);
    } finally {
      launchLock.current=false;setBusy("");setLaunchProgress("");
    }
  }

  async function uploadCaseMaterialsAndStart(item: QualificationReviewCase) {
    const files = caseFiles[item.id] ?? [];
    if (!files.length) return;
    setBusy(`case_materials:${item.id}`);
    setError("");
    setNotice("");
    try {
      const unreadableNames: string[] = [];
      for (let index = 0; index < files.length; index += 1) {
        const file = files[index];
        setCaseUploadProgress((current) => ({ ...current, [item.id]: `正在读取 ${file.name}（${index + 1}/${files.length}）…` }));
        const extraction = await extractQualificationMaterial(file);
        const uploaded = await uploadQualificationAttachment(
          file,
          "review_case",
          item.id,
          extraction.material.content,
          (progress) => setCaseUploadProgress((current) => ({ ...current, [item.id]: `正在上传 ${file.name}（${index + 1}/${files.length}）· ${progress}%` })),
        );
        if (!extraction.extracted || !materialHasReadableText(uploaded)) unreadableNames.push(file.name);
      }
      const refreshed = await loadWorkflow();
      const readyCase = refreshed.cases.find((candidate) => candidate.id === item.id);
      if (!readyCase?.employeeSnapshot.materials?.some(materialHasReadableText)) {
        throw new Error("原件已上传，但正文未解析，AI 预评未启动。请改用可提取文本的 PDF、Office 或文本文件后重试。");
      }
      setCaseFiles((current) => ({ ...current, [item.id]: [] }));
      setNotice(unreadableNames.length
        ? `${unreadableNames.join("、")} 的正文未解析；其余可读材料已锁定，正在启动 AI 预评。`
        : `${files.length} 份本次认证材料已锁定，正在启动 AI 预评。`);
      startAiPreReview(item.id);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "本次认证材料上传失败，请稍后重试。");
    } finally {
      setBusy("");
      setCaseUploadProgress((current) => ({ ...current, [item.id]: "" }));
    }
  }

  function startAiPreReview(caseId: string) {
    setAiStartSignals((current) => ({ ...current, [caseId]: (current[caseId] ?? 0) + 1 }));
  }

  async function attachAiPreReview(item: QualificationReviewCase, run: AiRunView) {
    if (run.status !== "succeeded") return;
    await post("attach_ai_pre_review", {
      caseId: item.id,
      expectedVersion: item.version,
      runKey: run.runKey,
    }, "AI 预评结果已锁定，现在可以分发给评委。", { rethrow: true, revealCaseId: item.id });
  }

  async function overrideAiPreReview(item: QualificationReviewCase) {
    const run = aiRuns[item.id];
    const reason = await dialogs.prompt({
      title: "跳过 AI 预评",
      description: "仅在 AI 运行失败、取消或无法启动时使用。",
      inputLabel: "跳过原因",
      placeholder: "请说明业务时限、服务故障及人工替代安排",
      confirmLabel: "记录原因并继续",
      required: true,
    });
    if (!reason) return;
    await post("override_ai_pre_review", {
      caseId: item.id,
      expectedVersion: item.version,
      reason,
      ...(run && ["failed", "canceled"].includes(run.status)
        ? { runKey: run.runKey }
        : { startupFailureCode: "AI_PRE_REVIEW_STARTUP_NOT_COMPLETED" }),
    }, "AI 预评跳过原因已记录，现在可以分发人工评审。", { revealCaseId: item.id });
  }

  async function removeCase(item: QualificationReviewCase) {
    const archive = canArchiveQualificationReviewCase(data?.role, item.status);
    setBusy(`remove_case:${item.id}`);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/qualification/review-workflow", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          caseId: item.id,
          expectedVersion: item.version,
          operation: archive ? "archive" : "cancel",
        }),
      });
      if (!response.ok) throw new Error(await readError(response));
      const body = await response.json() as { workflow: QualificationReviewWorkflowData };
      setData(body.workflow);
      setAssignmentDrafts((current) => mergeAssignmentDrafts(current, body.workflow));
      setCancelTarget(null);
      setNotice(archive
        ? "评审案例已移出队列。"
        : "评审案例已取消并移出工作队列。");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "评审案例移出队列失败，请稍后重试。");
    } finally {
      setBusy("");
    }
  }

  const boundEmployees = workspace.employees.filter((item) => item.employeeRecordId);
  const standardChoiceLabels = reviewChoiceLabels(publishedStandards.map(item=>({label:[item.position,item.centerName,item.departmentName,item.version].filter(Boolean).join(" · "),detail:item.id})));
  const poolGroups = useMemo(() => groupReviewerPool(data?.pool ?? [], data?.reviewCenters ?? []) as Array<{
    centerId: string;
    centerName: string;
    departments: Array<{ departmentId: string; departmentName: string; members: QualificationReviewerPoolMember[] }>;
  }>, [data?.pool, data?.reviewCenters]);
  const filteredCases = useMemo(() => {
    const query = queueQuery.trim().toLocaleLowerCase();
    return (data?.cases ?? []).filter((item) => (
      (!queueStage || item.status === queueStage)
      && (!query || [item.employeeName, item.centerName, item.departmentName, item.position]
        .some((value) => value.toLocaleLowerCase().includes(query)))
    ));
  }, [data?.cases, queueQuery, queueStage]);
  const stageOptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of data?.cases ?? []) counts.set(item.status, (counts.get(item.status) ?? 0) + 1);
    return [{ value: "", label: "全部阶段" }, ...reviewStages
      .filter(([status]) => counts.has(status) || status === queueStage)
      .map(([status, label]) => ({ value: status, label: label + "（" + (counts.get(status) || 0) + "）" }))];
  }, [data?.cases, queueStage]);
  const queueGroups = useMemo(() => groupReviewCasesByOrganization(filteredCases), [filteredCases]);
  const singleOrganization = queueGroups.length === 1 && queueGroups[0].departments.length === 1;
  const queueFiltered = Boolean(queueQuery.trim() || queueStage);
  const hrbpOptions: QualificationWorkflowPersonOption[] = data && selectedEmployee
    ? filterHrbpOptionsForEmployee(data.hrbpOptions, selectedEmployee)
    : data?.hrbpOptions ?? [];

  function toggleDispatchCenter(centerKey: string) {
    setCollapsedDispatchCenters((current) => {
      const next = new Set(current);
      if (next.has(centerKey)) next.delete(centerKey); else next.add(centerKey);
      return next;
    });
  }

  function toggleQueueCenter(centerKey: string) {
    setCollapsedQueueCenters((current) => {
      const next = new Set(current);
      if (next.has(centerKey)) next.delete(centerKey); else next.add(centerKey);
      return next;
    });
  }

  function toggleQueueDepartment(departmentKey: string) {
    setCollapsedQueueDepartments((current) => {
      const next = new Set(current);
      if (next.has(departmentKey)) next.delete(departmentKey); else next.add(departmentKey);
      return next;
    });
  }

  const workflowCoordinator = data?.role === "owner" || data?.role === "hrbp";
  const workflowTitle = <QualificationPageTitle code="03" title="正式任职资格评审"
    actions={(workflowCoordinator || recycleAction) && <>
      {workflowCoordinator && <Button aria-expanded={launchOpen} aria-label="展开发起正式评审" disabled={Boolean(busy)}
        icon={<Plus size={16} />} onClick={() => setLaunchOpen(true)} variant="primary">发起评审</Button>}
      {recycleAction}
    </>} />;

  if (!data) return <section aria-labelledby={recycleAction ? "q-page-title-03" : undefined} className="qr-workflow">
    {recycleAction && workflowTitle}
    {error ? <p role="alert">{error}</p> :
      <div className="qr-loading"><CeramicListSkeleton rows={3} label="正在加载正式评审工作台…" /></div>}
  </section>;

  const ownerAuthority = data.role === "owner";

  function actionLabel(item: QualificationReviewCase) {
    if (workflowCoordinator && item.status === "awaiting_distribution") return "分发评审";
    if (workflowCoordinator && item.status === "ready_for_synthesis") return "填写综合反馈";
    if (item.viewerMode === "department_feedback" && item.status === "recommended") return "办理部门确认";
    if (item.editableAssignmentId) return "填写我的评审";
    return "";
  }

  function renderCaseDetails(item: QualificationReviewCase, viewerRole: string, sourceActions: ReactNode) {
    const dispatchDraft = dispatch[item.id] ?? { reviewerUserIds: [], dueAt: dateAfter(5) };
    const selectedReviewerCount = dispatchDraft.reviewerUserIds.length;
    const dispatchTitleId = `qr-dispatch-title-${item.id}`;
    const canDispatch = workflowCoordinator && item.status === "awaiting_distribution";
    const canSynthesize = workflowCoordinator && item.status === "ready_for_synthesis";
    const canDecide = (viewerRole === "department_manager" || viewerRole === "owner") && item.viewerMode === "department_feedback" && item.status === "recommended";
    const needsFallbackReason = Boolean(item.decisionAuthority && item.decisionAuthority !== "department_manager");
    const fallbackReasonValue = fallbackReasons[item.id] ?? "";
    const decisionDisabled = Boolean(busy) || !(decisionNotes[item.id] ?? "").trim() || (needsFallbackReason && !fallbackReasonValue.trim());
    const synthesisDraft = synthesis[item.id] ?? { recommendation: "pending" as const, synthesisNote: "", feedbackNote: "" };
    return (
      <div className="qr-case-content" key={item.id} ref={setDetailContent}>
        <div className="qr-snapshot"><div><b>员工快照</b><p>{item.employeeSnapshot.summary || "暂无档案摘要"}</p><small>{item.employeeSnapshot.materials?.length ?? 0} 份员工材料</small></div><div><b>标准快照</b><p>{item.standardSnapshot.levels?.find((level) => level.level === item.targetLevel)?.summary || "标准要求已锁定"}</p><small>{item.standardSnapshot.attachments?.length ?? 0} 份标准材料</small></div></div>
        <QualificationReviewMaterials item={item} />
        {sourceActions}

        {workflowCoordinator && item.status === "awaiting_ai_pre_review" ? <section className="qr-case-material-intake">
          <div><b>补充本次认证材料</b></div>
          <label className="qr-launch-file-control"><Upload size={15} />选择文件<input accept=".pdf,.docx,.xlsx,.pptx,.txt,.md,.csv,.json,.xml,.rtf,.log,.eml" aria-label={`为${item.employeeName}补充本次认证材料`} multiple onChange={(event) => setCaseFiles((current) => ({ ...current, [item.id]: Array.from(event.target.files ?? []) }))} type="file" /></label>
          {(caseFiles[item.id]?.length ?? 0) > 0 ? <div className="qr-launch-file-list">{caseFiles[item.id].map((file, index) => <span key={`${file.name}:${file.size}:${index}`}><FileText size={14} />{file.name}<small>{fileSizeLabel(file.size)}</small><IconButton tooltip={false} label={`移除待上传文件：${file.name}`} onClick={() => setCaseFiles((current) => ({ ...current, [item.id]: (current[item.id] ?? []).filter((_, currentIndex) => currentIndex !== index) }))} type="button"><X size={13} /></IconButton></span>)}</div> : null}
          {caseUploadProgress[item.id] ? <p aria-live="polite" className="qr-launch-progress"><LoaderCircle className="spin" size={14} />{caseUploadProgress[item.id]}</p> : null}
          <Button variant="primary" disabled={Boolean(busy) || !(caseFiles[item.id]?.length ?? 0)} onClick={() => void uploadCaseMaterialsAndStart(item)} type="button"><Upload size={14} />上传并启动 AI 预评</Button>
        </section> : null}

        {item.aiPreReviewSnapshot ? <QualificationPreReviewReference snapshot={item.aiPreReviewSnapshot} /> : null}
        {workflowCoordinator && item.status === "awaiting_ai_pre_review" ? <QualificationPreReviewGate
          busy={Boolean(busy)}
          materialsReady={Boolean(item.employeeSnapshot.materials?.some(materialHasReadableText))}
          onOverride={() => { void overrideAiPreReview(item); }}
          onStart={() => startAiPreReview(item.id)}
          run={aiRuns[item.id]}
        /> : null}

        {canDispatch && <section aria-labelledby={dispatchTitleId} className="qr-action-box qr-dispatch" data-qualification-case-task tabIndex={-1}>
          <h3 id={dispatchTitleId}>人力资源专员分发评审</h3>
          <div className="qr-reviewer-groups">
            {poolGroups.length === 0 && <p className="qr-reviewer-empty">暂无已授权评委</p>}
            {poolGroups.map((center) => {
              const centerKey = `${item.id}:${center.centerId || "unassigned-center"}`;
              const centerCollapsed = collapsedDispatchCenters.has(centerKey);
              const centerReviewerIds = new Set(center.departments.flatMap((department) => department.members.map((member) => member.reviewerUserId)));
              const selectedCount = dispatchDraft.reviewerUserIds.filter((id) => centerReviewerIds.has(id)).length;
              return <section key={centerKey}>
                <h4>
                  <CardButton aria-expanded={!centerCollapsed} className="qr-reviewer-toggle" onClick={() => toggleDispatchCenter(centerKey)}>
                    <span className="qr-reviewer-center-name">
                      {centerCollapsed ? <ChevronRight aria-hidden="true" size={16} /> : <ChevronDown aria-hidden="true" size={16} />}
                      {center.centerName}
                    </span>
                    <span className="qr-reviewer-count">
                      <span>{centerReviewerIds.size} 名评委</span>
                      {selectedCount > 0 && <span className="qr-reviewer-selected">已选 {selectedCount}</span>}
                    </span>
                  </CardButton>
                </h4>
                {!centerCollapsed && (centerReviewerIds.size === 0
                  ? <p className="qr-reviewer-empty">暂无已授权评委</p>
                  : center.departments.map((department) => <div className="qr-reviewer-department" key={department.departmentId}>
                    <h5>{department.departmentName}</h5>
                    <div className="qr-reviewer-grid">
                      {department.members.map((member) => <label key={member.reviewerUserId}>
                        <input checked={dispatchDraft.reviewerUserIds.includes(member.reviewerUserId)} type="checkbox"
                          onChange={(event) => {
                            const checked = event.currentTarget.checked;
                            setDispatch((current) => {
                              const draft = current[item.id] ?? dispatchDraft;
                              return { ...current, [item.id]: {
                                ...draft,
                                reviewerUserIds: checked
                                  ? [...new Set([...draft.reviewerUserIds, member.reviewerUserId])]
                                  : draft.reviewerUserIds.filter((id) => id !== member.reviewerUserId),
                              } };
                            });
                          }} />
                        <span><b>{member.displayName}</b><small>{member.expertiseTags.join(" · ") || "通用评委"}</small></span>
                      </label>)}
                    </div>
                  </div>))}
              </section>;
            })}
          </div>
          <div className="qr-dispatch-footer">
            <label className="qr-date"><span>截止日</span>
              <DateInput min={dateAfter(0)} type="date" value={dispatchDraft.dueAt} onValueChange={dateValue => setDispatch((current) => ({ ...current, [item.id]: { ...dispatchDraft, dueAt: dateValue } }))} />
            </label>
            <div className="qr-dispatch-actions">
              <p role="status">{selectedReviewerCount ? `已选 ${selectedReviewerCount} 名评委` : "请先选择评委"}</p>
              <Button className="qr-dispatch-confirm" disabled={Boolean(busy) || selectedReviewerCount === 0} variant="primary"
                onClick={() => void post("dispatch", { caseId: item.id, expectedVersion: item.version, ...dispatchDraft }, "评审任务已分发给所选评委。", { revealCaseId: item.id })}>确认分发</Button>
            </div>
          </div>
        </section>}

        {item.assignments.map((assignment) => {
          const draft = assignmentDrafts[assignment.id];
          const editable = item.editableAssignmentId === assignment.id;
          return <section className="qr-assignment" key={assignment.id}>
            <header><div><b>{assignment.reviewerDisplayName}</b><span>{statusLabels[assignment.status] || assignment.status} · 截止 {assignment.dueAt}</span></div>{assignment.status === "submitted" && <small>{recommendationLabels[assignment.recommendation]}</small>}</header>
            {editable && draft ? <ManagerAssessmentForm
              assignment={assignment}
              aiPreReviewSnapshot={item.aiPreReviewSnapshot}
              busy={Boolean(busy)}
              draft={draft}
              onChange={(next) => setAssignmentDrafts((current) => ({ ...current, [assignment.id]: next }))}
              onSave={async (next) => {
                const res = await post("save_assignment", { assignmentId: assignment.id, expectedVersion: assignment.version, ...next }, "评审草稿已保存。", { revealCaseId: item.id });
                if (!res) throw new Error("save_failed");
              }}
              onSubmit={async (next) => (await post("submit_assignment", { assignmentId: assignment.id, expectedVersion: assignment.version, ...next }, "评审意见已提交。", { revealCaseId: item.id })) !== null}
              onStampComplete={() => setSubmittedAssignmentId(assignment.id)}
              requirements={lockedRequirements(item)}
              submittedSeal={submittedAssignmentId === assignment.id}
            /> : assignment.status === "submitted" ? <SubmittedManagerAssessment assignment={assignment} sealAnimated={submittedAssignmentId === assignment.id} /> : <p className="qr-muted">评委尚未提交</p>}
          </section>;
        })}

        {canSynthesize && <div className="qr-action-box" data-qualification-case-task tabIndex={-1}><b>人力资源专员综合意见与建议结果</b><label><span>建议评审结果</span><ChoiceSelect aria-label="建议评审结果" value={synthesisDraft.recommendation} options={[
          { value: "pending", label: "请选择" },
          { value: "pass", label: "建议通过" },
          { value: "conditional", label: "建议有条件通过" },
          { value: "not_pass", label: "建议暂不通过" },
        ]} onValueChange={(next) => setSynthesis((current) => ({ ...current, [item.id]: { ...synthesisDraft, recommendation: next as typeof synthesisDraft.recommendation } }))} /></label><label><span>综合意见</span><textarea value={synthesisDraft.synthesisNote} onChange={(event) => setSynthesis((current) => ({ ...current, [item.id]: { ...synthesisDraft, synthesisNote: event.target.value } }))} placeholder="综合各评委意见，说明一致项、分歧项和判断依据" /></label><label><span>给用人部门的反馈</span><textarea value={synthesisDraft.feedbackNote} onChange={(event) => setSynthesis((current) => ({ ...current, [item.id]: { ...synthesisDraft, feedbackNote: event.target.value } }))} placeholder="供用人部门决定本次任职资格是否通过" /></label><MorphActionButton variant="primary" disabled={Boolean(busy)} loadingLabel="提交中…" successLabel="已反馈部门" errorLabel="提交失败" onAction={async () => { const res = await post("recommend", { caseId: item.id, expectedVersion: item.version, ...synthesisDraft }, "建议评审结果已反馈给用人部门。", { revealCaseId: item.id }); if (!res) throw new Error("recommend_failed"); }}>提交综合建议</MorphActionButton></div>}

        {["recommended", "completed", "rejected"].includes(item.status) && <section aria-label="评审结论" className="qr-feedback">
          <header>
            <h3>评审结论</h3>
            <ForgeSealMark visible={item.finalDecision === "pass"} animated={Boolean(decidedSeals[item.id])} text="已核准 · 授级" />
          </header>
          <dl>
            <div><dt>建议结果</dt><dd><strong>{recommendationLabels[item.recommendation]}</strong></dd></div>
            <div className="qr-feedback-note"><dt>部门反馈</dt><dd><ReadableText text={item.feedbackNote || "—"} /></dd></div>
            <div className="qr-feedback-note"><dt>人力资源专员综合</dt><dd><ReadableText text={item.synthesisNote || "—"} /></dd></div>
            <div className={item.decisionNote ? "qr-feedback-note" : undefined}><dt>用人部门最终决定</dt><dd>
              <strong>{item.finalDecision === "pending" ? "待决定" : item.finalDecision === "pass" ? "通过" : "不通过"}</strong>
              {item.decisionNote && <ReadableText text={item.decisionNote} />}
            </dd></div>
          </dl>
        </section>}
        {canDecide && <div className="qr-action-box qr-decision-box" data-qualification-case-task tabIndex={-1}>
          <ForgeSealMark visible={Boolean(decidedSeals[item.id])} text="已核准 · 授级" />
          <b>用人部门最终确认</b>
          {needsFallbackReason && (
            <label>
              <span>代理终审原因</span>
              <input
                type="text"
                value={fallbackReasonValue}
                onChange={(event) => setFallbackReasons((current) => ({ ...current, [item.id]: event.target.value }))}
                placeholder="例如：本部门无单独部门经理，由中心负责人代为确认"
              />
            </label>
          )}
          <label><span>部门决定说明</span><textarea value={decisionNotes[item.id] ?? ""} onChange={(event) => setDecisionNotes((current) => ({ ...current, [item.id]: event.target.value }))} placeholder="写明同意或不同意的依据" /></label>
          <div className="qr-form-actions">
            <Button variant="secondary" className="secondary" disabled={decisionDisabled} onClick={() => void post("decide", { caseId: item.id, expectedVersion: item.version, decision: "not_pass", decisionNote: decisionNotes[item.id] ?? "", ...(needsFallbackReason ? { fallbackReason: fallbackReasonValue } : {}) }, "用人部门已确认不通过，结果已写入评审历史。", { revealCaseId: item.id })}>确认不通过</Button>
            <ForgeStampButton
              label="确认通过并回填"
              ariaLabel="确认通过并回填"
              stampedLabel="已落章回填"
              sealText="授"
              holdDurationMs={800}
              loading={busy === `decide:${item.id}`}
              disabled={decisionDisabled}
              onStampComplete={() => setDecidedSeals((current) => ({ ...current, [item.id]: true }))}
              onConfirm={async () => (await post("decide", { caseId: item.id, expectedVersion: item.version, decision: "pass", decisionNote: decisionNotes[item.id] ?? "", ...(needsFallbackReason ? { fallbackReason: fallbackReasonValue } : {}) }, "用人部门已确认通过，任职资格结果已回填员工档案。", { revealCaseId: item.id })) !== null}
            />
          </div>
        </div>}
        {workflowCoordinator && <a className="qr-export" href={`/api/qualification/review-workflow?export=${encodeURIComponent(item.id)}`}><Download size={14} />导出具体评审结果 CSV</a>}
        {(item.status === "completed" || item.status === "rejected") && <a className="qr-export"
          href={`/qualification?tab=idp&reviewId=${encodeURIComponent(item.id)}`}>
          {standaloneCaseId ? "查看或创建发展计划" : workspace.idps.some(plan => plan.reviewId === item.id) ? "查看本次评审的发展计划" : "从本次评审创建 IDP"}
        </a>}
      </div>
    );
  }

  const selectedCase = data.cases.find((item) => item.id === (standaloneCaseId ?? reviewId));
  const caseTitle = selectedCase ? `${selectedCase.employeeName} · ${selectedCase.position}` : "";
  const viewerLabels = {
    governance: "评审管理", hrbp: "HR 复核", assignment: "评委",
    department_feedback: "部门确认", department_observer: "部门查阅",
  };
  const caseDescription = selectedCase ? `${selectedCase.standardSnapshot.position} ${selectedCase.standardVersion} · 申报 ${selectedCase.targetLevel} · ${statusLabels[selectedCase.status]} · ${viewerLabels[selectedCase.viewerMode]}` : "";
  const caseDetail = selectedCase && <QualificationReviewDetail key={selectedCase.id} item={selectedCase}
    title={caseTitle} description={caseDescription} initialFocusRef={taskFocus} onClose={standaloneCaseId ? undefined : closeReview}
    locked={Boolean(selectedCase.aiRunKey || selectedCase.aiPreReviewStarted || aiRuns[selectedCase.id] || selectedCase.status !== "awaiting_ai_pre_review")}
    save={async source => Boolean(await post("attach_probation_evidence", {
      caseId: selectedCase.id, expectedVersion: selectedCase.version, reference: evidenceReference(source),
    }, "已引用该员工的试用成果。"))}
    renderDetails={sourceActions => renderCaseDetails(selectedCase, data.role, sourceActions)} />;
  // 抽屉关闭后仍继续读取预评进度，并将结果关联到案例。
  const activePreReviews = workflowCoordinator && data.cases
    .filter((item) => item.status === "awaiting_ai_pre_review" && aiStartSignals[item.id])
    .map((item) => <AiSurfaceLifecycle
      key={item.id}
      endpoint="/api/qualification/generate"
      hidePreflight
      launchLabel="启动 AI 预评"
      onRunChange={(run) => setAiRuns((current) => ({ ...current, [item.id]: run }))}
      onTerminal={(run) => attachAiPreReview(item, run)}
      preflight={{ ready: true, reason: "" }}
      request={{ action: "review", input: { caseId: item.id, employee: item.employeeSnapshot, standard: item.standardSnapshot, targetLevel: item.targetLevel } }}
      startSignal={aiStartSignals[item.id]}
      surface="qualification"
    />);

  const launchDialog = workflowCoordinator && launchOpen && <FormDialog open size="md" title="发起正式评审" className="qr-launch-dialog"
    closeLabel="关闭发起评审" busy={Boolean(busy)} onClose={() => setLaunchOpen(false)} formId="qr-launch-form"
    onSubmit={event => { event.preventDefault(); void launchFormalReview(); }}
    submitDisabled={!employeeId || !standardId || !targetLevel || (ownerAuthority && !hrbpUserId) || (!selectedEmployee?.materials?.some(materialHasReadableText) && !launchFiles.length && !launchEvidence)}
    submitLabel={<><ShieldCheck size={15} />{launchEvidence && !launchFiles.length ? "引用成果并创建案例" : "上传材料并创建案例"}</>}>
    <div className="qr-launch-form" id="qr-launch-content">
      <QualificationPersonPicker label="已绑定员工档案" options={qualificationEmployeeOptions(boundEmployees)}
        value={employeeId} placeholder="搜索姓名、工号、中心、部门或岗位" disabled={Boolean(busy)} required
        onValueChange={value => {
          setEmployeeId(value);
          setHrbpUserId("");
          setLaunchFiles([]);
          setChosenEvidence(null);
          setLaunchError("");
        }} />
      <label><span>已发布标准</span><ChoiceSelect aria-label="已发布标准" disabled={Boolean(busy)} required placeholder="请选择标准" value={standardId} options={[
        { value: "", label: "请选择标准" },
        ...publishedStandards.map((item, index) => ({ value: item.id, label: standardChoiceLabels[index] })),
      ]} onValueChange={(next) => { setStandardId(next); setTargetLevel(""); setChosenEvidence(null); setLaunchError(""); }} /></label>
      <label><span>申报任职资格</span><ChoiceSelect aria-label="申报任职资格" disabled={Boolean(busy)} required placeholder="请选择" value={targetLevel} options={[
        { value: "", label: "请选择" },
        ...(selectedStandard?.levels.map((item) => ({ value: item.level, label: `${item.level} · ${item.title || item.summary}` })) ?? []),
      ]} onValueChange={setTargetLevel} /></label>
      {ownerAuthority && <QualificationPersonPicker label="评审经办人" placeholder="搜索姓名、账号、中心或部门"
        value={hrbpUserId} onValueChange={setHrbpUserId} disabled={Boolean(busy)} required
        options={hrbpOptions.map(item => {
          const scopes = item.scopes.map(scope => [scope.centerName, scope.departmentName].filter(Boolean).join(" / "));
          return {
            value: item.userId,
            label: item.displayName,
            detail: [item.username, item.role === "hr_specialist" ? "人力资源部-共享服务组" : scopes.join("；")].filter(Boolean).join(" · "),
            terms: scopes,
          };
        })} />}
      {launchOpen && evidenceTarget && <LaunchProbationSource key={evidenceTargetKey} target={evidenceTarget} choice={launchEvidence} disabled={Boolean(busy)}
        onChange={source=>{setChosenEvidence(source ? {target:evidenceTargetKey,source} : null);setLaunchError("");}}/>}
      <label className="qr-launch-files"><span>上传本次认证材料</span><span className="qr-launch-file-control"><Upload size={15} />选择文件<input accept=".pdf,.docx,.xlsx,.pptx,.txt,.md,.csv,.json,.xml,.rtf,.log,.eml" aria-label="上传本次认证材料" disabled={Boolean(busy)} multiple onChange={(event) => setLaunchFiles(Array.from(event.target.files ?? []))} type="file" /></span><small>{selectedEmployee?.materials?.length ? `员工档案已有 ${selectedEmployee.materials.length} 份材料` : "单个文件最大 512 MB"}</small></label>
      {launchFiles.length ? <div aria-label="待上传认证材料" className="qr-launch-file-list">{launchFiles.map((file, index) => <span key={`${file.name}:${file.size}:${index}`}><FileText size={14} />{file.name}<small>{fileSizeLabel(file.size)}</small><IconButton tooltip={false} disabled={Boolean(busy)} label={`移除待上传文件：${file.name}`} onClick={() => setLaunchFiles((current) => current.filter((_, currentIndex) => currentIndex !== index))} type="button"><X size={13} /></IconButton></span>)}</div> : null}
      {launchError && <p role="alert">{launchError}</p>}
      {launchProgress ? <p aria-live="polite" className="qr-launch-progress"><LoaderCircle className="spin" size={14} />{launchProgress}</p> : null}
      {(!employeeId || !standardId || !targetLevel || (ownerAuthority && !hrbpUserId) || (!selectedEmployee?.materials?.some(materialHasReadableText) && !launchFiles.length && !launchEvidence)) &&
        <p className="q-action-note" role="status">{!boundEmployees.length ? "请先建立员工主档，再选择员工。" : !publishedStandards.length ? "请先发布至少一份适用的岗位标准。" : !employeeId ? "请选择本次申报的员工。" : !standardId || !targetLevel ? "请选择岗位标准和申报等级。" : ownerAuthority && !hrbpUserId ? "请选择对应部门的经办人。" : "请添加可读取的认证材料，或引用已确认的试用成果。"}</p>}
    </div>
  </FormDialog>;

  if (standaloneCaseId) return <section className="qualification-shell qr-workflow">
    {selectedCase ? <>
      {caseDetail}
      <div className="qr-pre-review-runs">{activePreReviews}</div>
    </> : <p role="status">该案例已不在当前评审范围。</p>}
  </section>;

  return (
    <section aria-labelledby="q-page-title-03" className="qr-workflow">
      {workflowTitle}
      <ul className="q-review-stages" aria-label="正式评审阶段分布">{reviewStages.map(([status, label]) => <li key={status}>
        <CardButton type="button" aria-pressed={queueStage === status} onClick={() => setQueueStage(current => current === status ? "" : status)}>
          <small>{label}</small><strong><OdometerNumber value={data.cases.filter(item => item.status === status).length} /></strong></CardButton></li>)}</ul>
      <section className="qr-queue-panel" aria-labelledby="qr-queue-title">
        {data.cases.length > 0 ? <header className="qr-queue-toolbar">
          <div className="qr-queue-title"><h3 id="qr-queue-title">{role === "department_manager" ? "我的评审与部门反馈" : "评审工作队列"}</h3>
            <span aria-live="polite">{queueFiltered ? `找到 ${filteredCases.length} 项，共 ${data.cases.length} 项` : `${data.cases.length} 项`}</span>
          </div>
          <div className="qr-queue-controls">
            <label className="qr-queue-search ui-search-field"><Search size={16} aria-hidden="true" />
              <input aria-label="查找员工或组织" onChange={event => setQueueQuery(event.target.value)}
                placeholder="搜索员工、岗位或部门" type="search" value={queueQuery} />
            </label>
            {(stageOptions.length > 2 || queueStage) && <ChoiceSelect aria-label="评审阶段" options={stageOptions} placeholder="全部阶段"
              value={queueStage} onValueChange={setQueueStage} />}
            {queueFiltered && <Button aria-label="清除队列筛选" onClick={() => { setQueueQuery(""); setQueueStage(""); }} variant="quiet">清除筛选</Button>}
          </div>
        </header> : <h3 className="sr-only" id="qr-queue-title">{role === "department_manager" ? "我的评审与部门反馈" : "评审工作队列"}</h3>}
        {data.cases.length === 0 ? <div className="qr-queue-empty">
          <span className="qr-queue-empty__icon" aria-hidden="true"><ClipboardList size={22} strokeWidth={1.6} /></span>
          <h3>暂无评审案例</h3>
          {workflowCoordinator && (boundEmployees.length === 0 && onEmployees ? <Button variant="primary" onClick={onEmployees}>查看员工资格档案</Button> :
            publishedStandards.length === 0 && onStandards ? <Button variant="primary" onClick={onStandards}>查看岗位标准</Button> :
            <Button variant="primary" icon={<Plus size={15} strokeWidth={2} />} onClick={() => setLaunchOpen(true)}>发起第一笔评审</Button>)}
        </div> : <div className="qr-case-list" data-flat={singleOrganization || undefined}>
          {filteredCases.length === 0 && <div className="qr-queue-empty" role="status"><span className="qr-queue-empty__icon" aria-hidden="true"><Search size={20} strokeWidth={1.6} /></span><p>没有符合当前条件的评审案例。</p></div>}
          {queueGroups.map((center) => {
            const centerKey = center.centerId || center.centerName;
            const centerCollapsed = !singleOrganization && !queueFiltered && collapsedQueueCenters.has(centerKey);
            const centerCaseCount = center.departments.reduce((total, department) => total + department.cases.length, 0);
            return <section className="qr-case-center" key={centerKey}>
              {!singleOrganization && <CardButton aria-expanded={!centerCollapsed} className="qr-case-center-toggle" onClick={() => toggleQueueCenter(centerKey)} type="button"><span>{centerCollapsed ? <ChevronRight size={17} /> : <ChevronDown size={17} />}<b>{center.centerName}</b></span><small>{center.departments.length} 个部门 · {centerCaseCount} 个案例</small></CardButton>}
              {!centerCollapsed && <div className="qr-case-departments">{center.departments.map((department) => {
                const departmentKey = `${centerKey}:${department.departmentId || department.departmentName}`;
                const departmentCollapsed = !singleOrganization && !queueFiltered && collapsedQueueDepartments.has(departmentKey);
                return <section className="qr-case-department" key={departmentKey}>
                  {!singleOrganization && <CardButton aria-expanded={!departmentCollapsed} className="qr-case-department-toggle" onClick={() => toggleQueueDepartment(departmentKey)} type="button"><span>{departmentCollapsed ? <ChevronRight size={15} /> : <ChevronDown size={15} />}<b>{department.departmentName}</b></span><small>{department.cases.length} 个案例</small></CardButton>}
                  {!departmentCollapsed && <HoverTrackList className="qr-case-department-list" itemSelector=".qr-case">{department.cases.map((item) => {
                    const canRemove = canCancelQualificationReviewCase(data.role, item.status)
                      || canArchiveQualificationReviewCase(data.role, item.status);
                    const taskLabel = actionLabel(item);
                    return <article className="qr-case" key={item.id}>
                      <QualificationCaseHeading
                        active={reviewId === item.id} busy={Boolean(busy)} item={item}
                        onArchive={canRemove ? () => { setError(""); setNotice(""); setCancelTarget(item); } : undefined}
                        onOpen={() => openReview(item.id)}
                        organization={singleOrganization ? [item.centerName, item.departmentName].filter(Boolean).join(" / ") : undefined}
                        statusLabel={statusLabels[item.status] || item.status}
                        task={taskLabel ? { label: taskLabel, open: () => { focusTask.current = true; openReview(item.id); } } : undefined}
                      />
                    </article>;
                  })}</HoverTrackList>}
                </section>;
              })}</div>}
            </section>;
          })}
        </div>}
      </section>
      {activePreReviews}
      <DialogPresence>{caseDetail || launchDialog}</DialogPresence>
      <ConfirmDialog
        busy={Boolean(cancelTarget) && busy === `remove_case:${cancelTarget?.id}`}
        confirmLabel={cancelTarget && canArchiveQualificationReviewCase(data.role, cancelTarget.status)
          ? "归档并移出"
          : "终止任务并移出"}
        description={cancelTarget && canArchiveQualificationReviewCase(data.role, cancelTarget.status)
          ? `仅归档队列显示，将 ${cancelTarget.employeeName} 的案例移出队列。`
          : cancelTarget?.assignments.length
            ? `将终止进行中的评审任务，并把 ${cancelTarget.employeeName} 的案例及 ${cancelTarget.assignments.length} 条分发记录移出队列。`
            : `将终止进行中的评审任务，并把 ${cancelTarget?.employeeName || "该员工"} 的案例移出队列。`}
        onCancel={() => { if (!busy) setCancelTarget(null); }}
        onConfirm={() => { if (cancelTarget) void removeCase(cancelTarget); }}
        open={Boolean(cancelTarget)}
        title="移出评审工作队列"
      />
    </section>
  );
}
