"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Activity, Check, FileUp, Link2, Save, ShieldCheck, X } from "lucide-react";
import { m } from "motion/react";

import { fetchForgeJson } from "../ai/forgeApiClient";
import { hasOwnerPermissions, type UserRole } from "../auth/roles";
import { FORGE_SPRINGS } from "../design-system/motionPresets";
import { ActionBar } from "../components/ui/ActionBar";
import { useDialogs } from "../components/DialogProvider";
import { Button, ButtonLink } from "../components/ui/Button";
import { ChoiceSelect } from "../components/ui/ChoiceSelect";
import { Disclosure } from "../components/ui/Disclosure";
import { EmptyState } from "../components/ui/EmptyState";
import { FileUploadField } from "../components/ui/FileUploadField";
import { Field } from "../components/ui/Field";
import { InlineNotice } from "../components/ui/InlineNotice";
import { useSiteMotion } from "../components/ui/Motion";
import { OdometerNumber, SpotlightCard } from "../components/ui/motion/primitives";
import { Pagination } from "../components/ui/Pagination";
import { SectionHeader } from "../components/ui/SectionHeader";
import { StatusTag } from "../components/ui/StatusTag";
import { type ToastTone } from "../components/ui/Toast";
import { useTransientToast } from "../components/ui/useTransientToast";
import {
  extractProjectMaterial,
  supportedMaterialExtensions,
} from "../workbench/materialReader";
import type {
  KnowledgeCandidate,
  KnowledgeMetrics,
  ProjectFeedbackRecord,
} from "../../db/knowledgeFlywheel";

type RequestState = "idle" | "working" | "done";

const statusLabels = {
  pending: "等待审核",
  approved: "已入库",
  rejected: "已拒绝",
} as const;

const adoptionLabels = {
  adopted: "直接采用",
  modified: "修改后采用",
  rejected: "未采用",
} as const;

export function KnowledgeIntake({
  role,
  initialScope = "personal",
  lockScope = false,
}: {
  role: UserRole;
  initialScope?: "personal" | "shared";
  lockScope?: boolean;
}) {
  const router = useRouter();
  const [fileKey, setFileKey] = useState(0);
  const [file, setFile] = useState<File | null>(null);
  const [kind, setKind] = useState("background");
  const [libraryScope, setLibraryScope] = useState(initialScope);
  const [notes, setNotes] = useState("");
  const [state, setState] = useState<RequestState>("idle");
  const [message, setMessage] = useState("");
  const [messageTone, setMessageTone] = useState<ToastTone>("info");
  useTransientToast(message, messageTone, { key: "knowledge-intake-message" });

  if (role === "visitor") return null;

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!file || state === "working") return;
    setState("working");
    setMessageTone("info");
    setMessage("正在提取材料中的事实、判断与来源锚点。");
    try {
      const material = await extractProjectMaterial(file);
      const formData = new FormData();
      formData.append("file", file);
      formData.append("kind", kind);
      formData.append("notes", notes);
      formData.append("libraryScope", libraryScope);
      formData.append("material", JSON.stringify(material));
      const { response, data } = await fetchForgeJson<{
        message?: string;
        error?: string;
      }>("/api/knowledge/candidates", {
        method: "POST",
        body: formData,
      });
      if (!response.ok) {
        throw new Error(data.error || "材料暂时无法进入候选区。");
      }
      setState("done");
      setMessageTone("success");
      setMessage(data.message || (libraryScope === "personal" ? "已保存到你的个人资料库。" : "已提交共享审核。"));
      setFile(null);
      setNotes("");
      setFileKey((key) => key + 1);
      router.refresh();
    } catch (error) {
      setState("idle");
      setMessageTone("error");
      setMessage(
        error instanceof Error ? error.message : "材料处理失败，请稍后重试。",
      );
    }
  }

  return (
    <section className="flywheel-panel flywheel-intake">
      <SectionHeader index="01" title={<span className="knowledge-section-title"><FileUp aria-hidden="true" size={24} strokeWidth={1.8} />上传资料</span>} />
      <form onSubmit={submit}>
        {lockScope ? (
          <Field label="入库范围">
            <input disabled value="申请共享 · 站点负责人审核" />
          </Field>
        ) : (
          <Field label="入库范围">
            <ChoiceSelect
              aria-label="入库范围"
              value={libraryScope}
              onValueChange={(next) => setLibraryScope(next as "personal" | "shared")}
              options={[
                { value: "personal", label: "我的资料库 · 仅本人" },
                { value: "shared", label: "申请共享 · 负责人审核" },
              ]}
            />
          </Field>
        )}
        <Field label="材料类型">
          <ChoiceSelect
            aria-label="材料类型"
            value={kind}
            onValueChange={setKind}
            options={[
              { value: "background", label: "当前背景" },
              { value: "case", label: "历史案例" },
              { value: "method", label: "脱敏方法卡" },
            ]}
          />
        </Field>
        <div className="flywheel-file">
          <FileUploadField
            key={fileKey}
            label="选择文件"
            name="knowledgeFile"
            accept={supportedMaterialExtensions}
            typeHint="PDF、Word、Excel、PPT、HTML、TXT、Markdown 或 CSV"
            sizeHint={file ? `${(file.size / 1024).toFixed(0)} KB` : "单个文件不超过 12 MB"}
            required
            disabled={state === "working"}
            onFileChange={setFile}
          />
        </div>
        <Field className="flywheel-notes" label={libraryScope === "personal" ? "给自己的说明（可选）" : "给审核人的说明（可选）"}>
          <textarea
            onChange={(event) => setNotes(event.target.value)}
            placeholder="例如：这是当前有效制度，重点核对第3页；或只提炼方法，不保留公司信息。"
            rows={4}
            value={notes}
          />
        </Field>
        <ActionBar label="材料入库操作">
          <Button actionId="knowledge-intake-submit" disabled={!file} icon={<FileUp size={17} strokeWidth={1.8} />} loading={state === "working"} type="submit" variant="secondary">{libraryScope === "personal" ? "保存到我的资料库" : "提交共享审核"}</Button>
        </ActionBar>
      </form>
    </section>
  );
}

export function CandidateQueue({
  candidates,
  role,
}: {
  candidates: KnowledgeCandidate[];
  role: UserRole;
}) {
  const dialogs = useDialogs();
  const router = useRouter();
  const [workingId, setWorkingId] = useState("");
  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [resolvedSearch, setResolvedSearch] = useState("");
  const [resolvedStatus, setResolvedStatus] = useState("all");
  const [resolvedPage, setResolvedPage] = useState(1);
  useTransientToast(error, "error", { key: "knowledge-candidate-queue-error" });
  useTransientToast(message, "success", { key: "knowledge-candidate-queue-message" });
  const sharedCandidates = candidates.filter(
    (item) => item.libraryScope === "shared",
  );
  const pending = sharedCandidates.filter((item) => item.status === "pending");
  const resolved = sharedCandidates.filter((item) => item.status !== "pending");
  const filteredResolved = resolved.filter((item) =>
    (resolvedStatus === "all" || item.status === resolvedStatus) &&
    `${item.title} ${item.reviewer || item.submittedBy}`.toLowerCase().includes(resolvedSearch.trim().toLowerCase()),
  );
  const resolvedPageCount = Math.max(1, Math.ceil(filteredResolved.length / 20));
  const currentResolvedPage = Math.min(resolvedPage, resolvedPageCount);

  async function decide(
    id: string,
    decision: "approved" | "rejected",
  ) {
    if (workingId) return;
    setWorkingId(id);
    setError("");
    setMessage("");
    try {
      const { response, data } = await fetchForgeJson<{
        error?: string;
        message?: string;
      }>("/api/knowledge/candidates", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id,
          decision,
          reviewNote: reviewNotes[id] ?? "",
        }),
      });
      if (!response.ok) throw new Error(data.error || "审核操作失败。");
      setMessage(
        data.message ||
          (decision === "approved"
            ? "已生成共享知识副本。"
            : "候选知识已拒绝。"),
      );
      router.refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "审核操作失败。");
    } finally {
      setWorkingId("");
    }
  }

  async function reject(candidate: KnowledgeCandidate) {
    if (!(await dialogs.confirm({
      title: "驳回共享申请？",
      description: `《${candidate.title}》将转入已处理记录。本次申请无法入库。`,
      confirmLabel: "驳回申请",
      tone: "danger",
    }))) return;
    await decide(candidate.id, "rejected");
  }

  if (role === "visitor") return null;

  return (
    <section className="flywheel-panel candidate-queue" data-motion-scope="candidate-queue">
      <SectionHeader
        actions={<StatusTag status={pending.length ? "warning" : "neutral"}>待处理 {pending.length}</StatusTag>}
        index="02"
        title={<span className="knowledge-section-title"><ShieldCheck aria-hidden="true" size={24} strokeWidth={1.8} />{hasOwnerPermissions(role) ? "共享资料审核" : "我的共享申请"}</span>}
      />
      {error && <InlineNotice title="审核操作失败" tone="error">{error}</InlineNotice>}
      {pending.length === 0 ? (
        <EmptyState variant="empty" title="当前没有等待审核的候选知识" description="新的共享申请会出现在这里。" />
      ) : (
        <div className="candidate-list">
          {pending.map((candidate) => (
            <article key={candidate.id}>
              <header>
                <StatusTag status="neutral">{{ background: "背景", case: "案例", method: "方法" }[candidate.kind]} · {candidate.evidenceGrade}</StatusTag>
                <small>{candidate.extractionMode === "ai" ? "AI 提炼" : "待人工核对"} · {candidate.submittedBy}</small>
              </header>
              <h3>{candidate.title}</h3>
              <p>{candidate.summary}</p>
              <dl>
                <div>
                  <dt>怎么复用</dt>
                  <dd>{candidate.reuse}</dd>
                </div>
                <div>
                  <dt>使用边界</dt>
                  <dd>{candidate.boundary}</dd>
                </div>
                <div>
                  <dt>来源位置</dt>
                  <dd>{candidate.sourceAnchor}</dd>
                </div>
              </dl>
              {candidate.sourceObjectKey && (
                <ButtonLink
                  className="candidate-source-link"
                  href={`/api/knowledge/candidates/source?id=${encodeURIComponent(candidate.id)}`}
                  icon={<Link2 size={15} strokeWidth={1.8} />}
                  size="small"
                  variant="quiet"
                >
                  下载原文件
                </ButtonLink>
              )}
            {hasOwnerPermissions(role) && (
                <div className="candidate-actions">
                  <Field className="candidate-review-note" label="审核备注（可选）">
                    <textarea
                      onChange={(event) =>
                        setReviewNotes((current) => ({
                          ...current,
                          [candidate.id]: event.target.value,
                        }))
                      }
                      placeholder="说明批准或拒绝的依据"
                      rows={2}
                      value={reviewNotes[candidate.id] ?? ""}
                    />
                  </Field>
                  <Button
                    actionId={`knowledge-approve-${candidate.id}`}
                    disabled={Boolean(workingId)}
                    icon={<Check size={16} strokeWidth={1.8} />}
                    loading={workingId === candidate.id}
                    onClick={() => decide(candidate.id, "approved")}
                    variant="secondary"
                  >
                    批准入库
                  </Button>
                  <Button
                    actionId={`knowledge-reject-${candidate.id}`}
                    className="is-secondary"
                    disabled={Boolean(workingId)}
                    icon={<X size={16} strokeWidth={1.8} />}
                    onClick={() => void reject(candidate)}
                    variant="danger"
                  >
                    拒绝
                  </Button>
                </div>
              )}
            </article>
          ))}
        </div>
      )}
      {resolved.length > 0 && (
        <Disclosure actionId="knowledge-resolved-records" className="resolved-candidates" label={`查看已处理记录（${resolved.length}）`}>
          <div className="resolved-candidate-filters">
            <Field label="搜索已处理资料"><input value={resolvedSearch} onChange={(event) => { setResolvedSearch(event.target.value); setResolvedPage(1); }} placeholder="标题或审核人" /></Field>
            <Field label="已处理状态"><ChoiceSelect aria-label="已处理状态" compact value={resolvedStatus} onValueChange={(next) => { setResolvedStatus(next); setResolvedPage(1); }} options={[{ value: "all", label: "全部状态" }, { value: "approved", label: "已入库" }, { value: "rejected", label: "已拒绝" }]} /></Field>
          </div>
          <div data-motion-region="page">
            {filteredResolved.slice((currentResolvedPage - 1) * 20, currentResolvedPage * 20).map((candidate) => (
              <p key={candidate.id}>
                <b>{candidate.title}</b>
                <span>{statusLabels[candidate.status]} · {candidate.reviewer || candidate.submittedBy}</span>
              </p>
            ))}
            {filteredResolved.length === 0 && <EmptyState variant="filtered" title="没有匹配的已处理记录" action={<Button onClick={() => { setResolvedSearch(""); setResolvedStatus("all"); setResolvedPage(1); }}>清除筛选</Button>} />}
          </div>
          {filteredResolved.length > 20 && <Pagination label="已处理资料分页" onPageChange={setResolvedPage} page={currentResolvedPage} pageCount={resolvedPageCount} total={filteredResolved.length} />}
        </Disclosure>
      )}
    </section>
  );
}

export function ProjectFeedbackForm({
  knowledgeOptions,
}: {
  knowledgeOptions: Array<{ id: string; title: string }>;
}) {
  const router = useRouter();
  const [projectName, setProjectName] = useState("");
  const [projectId, setProjectId] = useState("");
  const [adoption, setAdoption] = useState("modified");
  const [changeSummary, setChangeSummary] = useState("");
  const [outcome, setOutcome] = useState("");
  const [outcomeSignal, setOutcomeSignal] = useState("");
  const [knowledgeIds, setKnowledgeIds] = useState<string[]>([]);
  const [state, setState] = useState<RequestState>("idle");
  const [message, setMessage] = useState("");
  const [messageTone, setMessageTone] = useState<ToastTone>("info");
  useTransientToast(message, messageTone, { key: "knowledge-project-feedback-message" });

  const selectedLabel = useMemo(
    () =>
      knowledgeIds.length
        ? `已关联 ${knowledgeIds.length} 条知识`
        : "未关联具体知识",
    [knowledgeIds],
  );

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setState("working");
    setMessage("");
    setMessageTone("info");
    try {
      const { response, data } = await fetchForgeJson<{
        error?: string;
      }>("/api/knowledge/feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          projectId,
          projectName,
          adoption,
          changeSummary,
          outcome,
          outcomeSignal,
          knowledgeIds,
        }),
      });
      if (!response.ok) throw new Error(data.error || "项目反馈保存失败。");
      setState("done");
      setMessageTone("success");
      setMessage("项目采用与结果已经记录，可在知识效果看板查看。");
      setProjectName("");
      setProjectId("");
      setChangeSummary("");
      setOutcome("");
      setOutcomeSignal("");
      setKnowledgeIds([]);
      router.refresh();
    } catch (error) {
      setState("idle");
      setMessageTone("error");
      setMessage(
        error instanceof Error ? error.message : "项目反馈保存失败。",
      );
    }
  }

  return (
    <section className="flywheel-panel feedback-form" id="project-feedback">
      <SectionHeader index="03" title="项目使用反馈"  />
      <form onSubmit={submit}>
        <Field label="项目名称" required>
          <input
            onChange={(event) => setProjectName(event.target.value)}
            placeholder="例如：研发岗位任职资格试点"
            required
            value={projectName}
          />
        </Field>
        <Field label="项目 ID（可选）">
          <input
            onChange={(event) => setProjectId(event.target.value)}
            placeholder="可填写关联项目ID"
            value={projectId}
          />
        </Field>
        <Field label="采用情况">
          <ChoiceSelect
            aria-label="采用情况"
            onValueChange={setAdoption}
            value={adoption}
            options={[
              { value: "adopted", label: "直接采用" },
              { value: "modified", label: "修改后采用" },
              { value: "rejected", label: "未采用" },
            ]}
          />
        </Field>
        <Field className="feedback-wide" label="你修改了什么 / 为什么没采用">
          <textarea
            onChange={(event) => setChangeSummary(event.target.value)}
            placeholder="记录AI建议与实际判断之间的差异。"
            rows={3}
            value={changeSummary}
          />
        </Field>
        <Field className="feedback-wide" label="实际结果或阶段变化">
          <textarea
            onChange={(event) => setOutcome(event.target.value)}
            placeholder="例如：两周试点后，访谈准备时间下降；或暂未实施。"
            rows={3}
            value={outcome}
          />
        </Field>
        <Field label="验证信号">
          <input
            onChange={(event) => setOutcomeSignal(event.target.value)}
            placeholder="指标、观察或反向信号"
            value={outcomeSignal}
          />
        </Field>
        <Field helper={selectedLabel} label="关联知识">
          <ChoiceSelect
            aria-label="关联知识"
            placeholder={selectedLabel}
            value=""
            onValueChange={(id) => {
              if (id && !knowledgeIds.includes(id)) {
                setKnowledgeIds((current) => [...current, id].slice(0, 12));
              }
            }}
            options={[
              { value: "", label: selectedLabel },
              ...knowledgeOptions.map((item) => ({
                value: item.id,
                label: `${item.id} · ${item.title}`,
              })),
            ]}
          />
        </Field>
        {knowledgeIds.length > 0 && <div className="feedback-linked-knowledge"><span>{knowledgeIds.join(" · ")}</span><Button actionId="knowledge-feedback-clear-links" onClick={() => setKnowledgeIds([])} size="small" variant="quiet">清空关联</Button></div>}
        <ActionBar label="项目反馈操作">
          <Button actionId="knowledge-feedback-submit" icon={<Save size={17} strokeWidth={1.8} />} loading={state === "working"} type="submit" variant="secondary">记录采用与结果</Button>
        </ActionBar>
      </form>
    </section>
  );
}

export function KnowledgeMetricsPanel({
  metrics,
  feedback,
}: {
  metrics: KnowledgeMetrics;
  feedback: ProjectFeedbackRecord[];
}) {
  const { reducedMotion } = useSiteMotion();
  const [activeSector, setActiveSector] = useState(0);
  const hitRate =
    metrics.totalRuns > 0
      ? Math.round((metrics.runsWithKnowledge / metrics.totalRuns) * 100)
      : 0;
  const adoptionBase = metrics.adopted + metrics.modified + metrics.rejected;
  const adoptionRate =
    adoptionBase > 0
      ? Math.round(((metrics.adopted + metrics.modified) / adoptionBase) * 100)
      : 0;
  const totalHits = metrics.backgroundHits + metrics.caseHits + metrics.methodHits;

  const wheelSectors = [
    { key: "intake", label: "候选入库", value: metrics.pendingCandidates, unit: "条待审", detail: `批准 ${metrics.approvedCandidates} · 拒绝 ${metrics.rejectedCandidates}` },
    { key: "hit", label: "知识命中", value: hitRate, unit: "%", detail: `共 ${metrics.totalRuns} 次 AI 运行命中 ${totalHits} 份知识` },
    { key: "adopt", label: "建议采用", value: adoptionRate, unit: "%", detail: `累计有效回填 ${metrics.feedbackTotal} 条项目反馈` },
    { key: "outcome", label: "复盘沉淀", value: metrics.outcomeRecorded, unit: "条结果", detail: "" },
  ] as const;
  const currentSector = wheelSectors[activeSector] ?? wheelSectors[0];
  const dialAngle = -activeSector * 90;

  return (
    <section className="flywheel-panel metrics-panel">
      <SectionHeader index="04" title={<span className="knowledge-section-title"><Activity aria-hidden="true" size={24} strokeWidth={1.8} />知识效果看板</span>}  />
      <div className="flywheel-dial-stage">
        <div className="flywheel-dial-visual" aria-hidden="true">
          <svg viewBox="0 0 180 180" width="176" height="176" className="flywheel-dial-svg">
            <circle cx="90" cy="90" r="76" className="flywheel-dial-outer" />
            <m.g
              style={{ transformOrigin: "90px 90px" }}
              animate={{ rotate: dialAngle }}
              transition={reducedMotion ? { duration: 0 } : FORGE_SPRINGS.expressive}
            >
              {wheelSectors.map((sector, idx) => {
                const start = ((idx * 90 - 135) * Math.PI) / 180;
                const end = ((idx * 90 - 45) * Math.PI) / 180;
                const rOuter = 74;
                const rInner = 46;
                const x1 = 90 + rOuter * Math.cos(start);
                const y1 = 90 + rOuter * Math.sin(start);
                const x2 = 90 + rOuter * Math.cos(end);
                const y2 = 90 + rOuter * Math.sin(end);
                const x3 = 90 + rInner * Math.cos(end);
                const y3 = 90 + rInner * Math.sin(end);
                const x4 = 90 + rInner * Math.cos(start);
                const y4 = 90 + rInner * Math.sin(start);
                const d = `M ${x1.toFixed(1)} ${y1.toFixed(1)} A ${rOuter} ${rOuter} 0 0 1 ${x2.toFixed(1)} ${y2.toFixed(1)} L ${x3.toFixed(1)} ${y3.toFixed(1)} A ${rInner} ${rInner} 0 0 0 ${x4.toFixed(1)} ${y4.toFixed(1)} Z`;
                return (
                  <path
                    key={sector.key}
                    d={d}
                    className="flywheel-dial-wedge"
                    data-active={idx === activeSector ? "true" : "false"}
                  />
                );
              })}
            </m.g>
            <circle cx="90" cy="90" r="41" className="flywheel-dial-core" />
            <polygon points="90,8 84,20 96,20" className="flywheel-dial-pointer" />
          </svg>
          <div className="flywheel-dial-center">
            <strong><OdometerNumber value={currentSector.value} suffix={currentSector.unit === "%" ? "%" : ""} /></strong>
            <span>{currentSector.unit === "%" ? currentSector.label : currentSector.unit}</span>
          </div>
        </div>
        <div className="flywheel-dial-controls">
          <div className="flywheel-dial-tabs" role="group" aria-label="知识飞轮环节切换">
            {wheelSectors.map((sector, idx) => (
              <Button
                key={sector.key}
                size="small"
                variant={idx === activeSector ? "primary" : "quiet"}
                aria-pressed={idx === activeSector}
                onMouseEnter={() => setActiveSector(idx)}
                onClick={() => setActiveSector(idx)}
              >
                {sector.label}
              </Button>
            ))}
          </div>
          <p className="flywheel-dial-caption">
            <strong>{currentSector.label}</strong> · {currentSector.detail}
          </p>
        </div>
      </div>
      <div className="metric-grid">
        <SpotlightCard staggerIndex={0} className="flywheel-metric-shell"><article>
          <span>AI运行</span>
          <b><OdometerNumber value={metrics.totalRuns} /></b>
          <small>有知识命中 {hitRate}%</small>
        </article></SpotlightCard>
        <SpotlightCard staggerIndex={1} className="flywheel-metric-shell"><article>
          <span>调用结构</span>
          <b><OdometerNumber value={totalHits} /></b>
          <small>背景 {metrics.backgroundHits} · 案例 {metrics.caseHits} · 方法 {metrics.methodHits}</small>
        </article></SpotlightCard>
        <SpotlightCard staggerIndex={2} className="flywheel-metric-shell"><article>
          <span>候选队列</span>
          <b><OdometerNumber value={metrics.pendingCandidates} /></b>
          <small>批准 {metrics.approvedCandidates} · 拒绝 {metrics.rejectedCandidates}</small>
        </article></SpotlightCard>
        <SpotlightCard staggerIndex={3} className="flywheel-metric-shell"><article>
          <span>建议采用率</span>
          <b><OdometerNumber value={adoptionRate} suffix="%" /></b>
          <small>有效回填 {metrics.feedbackTotal} 条</small>
        </article></SpotlightCard>
        <SpotlightCard staggerIndex={4} className="flywheel-metric-shell"><article>
          <span>结果记录</span>
          <b><OdometerNumber value={metrics.outcomeRecorded} /></b>
        </article></SpotlightCard>
      </div>
      {feedback.length === 0 ? (
        <EmptyState variant="empty" title="暂无项目反馈" description="记录项目采用情况后，可在这里查看最近的反馈。" />
      ) : (
        <div className="feedback-history">
          <h3>最近项目反馈</h3>
          {feedback.slice(0, 8).map((item) => (
            <article key={item.id}>
              <div>
                <b>{item.projectName}</b>
                <span>{adoptionLabels[item.adoption]} · {item.username}</span>
              </div>
              <p>{item.outcome || item.changeSummary || "尚未补充结果。"}</p>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
