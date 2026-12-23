"use client";

import { Button } from "../components/ui/Button";
import { ChoiceSelect } from "../components/ui/ChoiceSelect";
import { tenantFetch as fetch } from "../../lib/client/tenantFetch";

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";

import type { OrganizationDirectory } from "../../db/organizationDirectory";
import type { AiRunView } from "../../features/ai/runTypes";
import { FormDialog } from "../components/ui/Dialog";
import { AiSurfaceLifecycle } from "../ai/AiSurfaceLifecycle";
import { supportedMaterialExtensions } from "../workbench/materialReader";
import { QUALIFICATION_LEVEL_CODES } from "./parameters";
import { extractQualificationMaterial } from "./qualificationAttachmentUpload";
import { qualificationCapabilityCodeReferences } from "./standardCodes";
import {
  clearQualificationStandardDraft,
  QUALIFICATION_STANDARD_SCOPED_NEW_DRAFT_KEY,
  readQualificationStandardDraft,
  standardFromAiRun,
  updateQualificationStandardDraft,
} from "./qualificationStandardDraftMemory";
import { QualificationCriteriaEditor } from "./QualificationCriteriaEditor";
import { QualificationGenerationProvenance } from "./QualificationReviewWorkflow";
import {
  createQualificationCriteriaDraft,
  qualificationCriteriaForSubmission,
} from "./standardCriteria";
import type { QualificationStandard, QualificationWorkspaceData, Requirement } from "./types";

type Scope = { centerId: string; centerName: string; departmentId: string; departmentName: string };

export type ScopedQualificationAccess = {
  scopes?: Scope[];
  organizationDirectory?: OrganizationDirectory;
};

export type ScopedQualificationCreateResponse = {
  workspace: QualificationWorkspaceData;
  access?: ScopedQualificationAccess;
};

function requirementDraftsFromStandard(standard?: QualificationStandard) {
  const levels = standard
    ? standard.levels.filter((item) => QUALIFICATION_LEVEL_CODES.includes(item.level as typeof QUALIFICATION_LEVEL_CODES[number]))
    : [{ level: "L2", requirements: undefined }];
  return Object.fromEntries(levels.map((item) => [
    item.level,
    createQualificationCriteriaDraft(item.level, item.requirements),
  ])) as Record<string, Requirement[]>;
}

function errorMessage(value: unknown, fallback: string) {
  return value && typeof value === "object" && "error" in value && typeof value.error === "string"
    ? value.error
    : fallback;
}

export function ScopedQualificationStandardEditor({
  access,
  initialStandard,
  onClose,
  onCreated,
  standards,
  workspaceVersion, open = true, onExitComplete,
}: {
  access: ScopedQualificationAccess;
  initialStandard?: QualificationStandard;
  onClose: () => void;
  onCreated: (result: ScopedQualificationCreateResponse) => void;
  standards: QualificationStandard[];
  workspaceVersion: number; open?: boolean; onExitComplete?: () => void;
}) {
  const directory = useMemo(() => access.organizationDirectory ?? { centers: [], departments: [], positions: [] }, [access.organizationDirectory]);
  const draftKey = initialStandard ? `version:${initialStandard.id}` : QUALIFICATION_STANDARD_SCOPED_NEW_DRAFT_KEY;
  const [memory] = useState(() => readQualificationStandardDraft(draftKey));
  const initialCenterId = initialStandard?.centerId
    ?? directory.centers.find((item) => initialStandard?.jobFamily.includes(item.label))?.id
    ?? "";
  const initialDepartmentId = initialStandard?.departmentId
    ?? directory.departments.find((item) => item.centerId === initialCenterId && initialStandard?.jobFamily.includes(item.label))?.id
    ?? "";
  const initialPositionId = initialStandard?.positionId
    ?? directory.positions.find((item) => item.centerId === initialCenterId && item.departmentId === initialDepartmentId && item.label === initialStandard?.position)?.id
    ?? "";
  const initialLevel = initialStandard?.levels.find((item) => QUALIFICATION_LEVEL_CODES.includes(item.level as typeof QUALIFICATION_LEVEL_CODES[number]));
  const restoredLevel = memory?.activeLevel && QUALIFICATION_LEVEL_CODES.includes(memory.activeLevel as typeof QUALIFICATION_LEVEL_CODES[number])
    ? memory.activeLevel as typeof QUALIFICATION_LEVEL_CODES[number]
    : (initialLevel?.level as typeof QUALIFICATION_LEVEL_CODES[number] | undefined) ?? "L2";
  const [centerId, setCenterId] = useState(memory?.centerId || initialCenterId);
  const [departmentId, setDepartmentId] = useState(memory?.departmentId || initialDepartmentId);
  const [positionId, setPositionId] = useState(initialPositionId);
  const [positionName, setPositionName] = useState(memory?.position || initialStandard?.position || "");
  const [level, setLevel] = useState<(typeof QUALIFICATION_LEVEL_CODES)[number]>(restoredLevel);
  const [requirementDrafts, setRequirementDrafts] = useState<Record<string, Requirement[]>>(() => Object.keys(memory?.drafts ?? {}).length ? memory!.drafts : requirementDraftsFromStandard(initialStandard));
  const [sourceFiles, setSourceFiles] = useState<File[]>([]);
  const [sourceFileNames, setSourceFileNames] = useState<string[]>(() => memory?.sourceFileNames ?? []);
  const [sourceName, setSourceName] = useState(memory?.sourceFileNames.length ? "AI 提取后人工确认" : "人力资源专员手工录入");
  const [extractedLabel, setExtractedLabel] = useState(() => memory ? "已恢复上次未提交的标准草稿；请继续校对或保存。" : "");
  const [extracting, setExtracting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [generationRequest, setGenerationRequest] = useState<{
    action: "standard";
    input: Record<string, unknown>;
    source: "provider" | "rules-fallback";
    workspaceVersion: number;
  } | null>(null);
  const [generationRun, setGenerationRun] = useState<AiRunView | null>(null);
  const [generationStartSignal, setGenerationStartSignal] = useState(0);
  const [runKey, setRunKey] = useState(memory?.runKey ?? "");
  const [appliedRunKey, setAppliedRunKey] = useState(memory?.appliedRunKey ?? "");
  const appliedRunKeyRef = useRef(memory?.appliedRunKey ?? "");
  const initialFocusRef = useRef<HTMLInputElement>(null);
  const departments = useMemo(
    () => directory.departments.filter((item) => item.centerId === centerId),
    [centerId, directory.departments],
  );
  const positions = useMemo(
    () => directory.positions.filter((item) => item.centerId === centerId && item.departmentId === departmentId),
    [centerId, departmentId, directory.positions],
  );

  const applyExtractedStandard = useCallback((standard: QualificationStandard, sourceRunKey = "", restored = false) => {
    if (sourceRunKey && appliedRunKeyRef.current === sourceRunKey) return true;
    const nextDrafts = requirementDraftsFromStandard(standard);
    const extractedLevel = standard.levels.find((item) =>
      QUALIFICATION_LEVEL_CODES.includes(item.level as typeof QUALIFICATION_LEVEL_CODES[number]),
    );
    if (!extractedLevel || !Object.keys(nextDrafts).length) return false;
    setRequirementDrafts((current) => ({ ...current, ...nextDrafts }));
    setLevel(extractedLevel.level as typeof level);
    setSourceName("AI 提取后人工确认");
    const inferredCenter = directory.centers.find((item) =>
      item.id === standard.centerId
      || item.label === standard.centerName
      || standard.jobFamily.includes(item.label),
    );
    const nextCenterId = inferredCenter?.id ?? centerId;
    const inferredDepartment = directory.departments.find((item) =>
      item.centerId === nextCenterId
      && (item.id === standard.departmentId
        || item.label === standard.departmentName
        || standard.jobFamily.includes(item.label)),
    );
    const nextDepartmentId = inferredDepartment?.id ?? departmentId;
    const inferredPosition = directory.positions.find((item) =>
      item.centerId === nextCenterId
      && item.departmentId === nextDepartmentId
      && (item.id === standard.positionId || item.label === standard.position),
    );
    if (!initialStandard) {
      if (inferredCenter) setCenterId(nextCenterId);
      if (inferredDepartment) setDepartmentId(nextDepartmentId);
      setPositionId(inferredPosition?.id ?? "");
      setPositionName(standard.position);
    }
    setExtractedLabel(`${standard.position || "待确认岗位"} · ${extractedLevel.level} · ${restored ? "AI 结果已恢复待校对" : "已回填待校对"}`);
    if (sourceRunKey) {
      appliedRunKeyRef.current = sourceRunKey;
      setRunKey(sourceRunKey);
      setAppliedRunKey(sourceRunKey);
      updateQualificationStandardDraft(draftKey, { runKey: sourceRunKey, appliedRunKey: sourceRunKey });
    }
    setError("");
    return true;
  }, [centerId, departmentId, directory, draftKey, initialStandard]);

  useEffect(() => {
    const hasContent = Boolean(
      centerId || departmentId || positionName.trim() || sourceFileNames.length || runKey
      || Object.values(requirementDrafts).some((items) => items.some((item) => item.description.trim() || item.code?.trim() || item.name?.trim())),
    );
    if (!hasContent && !memory) return;
    updateQualificationStandardDraft(draftKey, {
      centerId,
      departmentId,
      position: positionName,
      minimumLevel: level,
      maximumLevel: level,
      activeLevel: level,
      extractedLevels: [level],
      drafts: requirementDrafts,
      sourceFileNames,
      runKey,
      appliedRunKey,
    });
  }, [appliedRunKey, centerId, departmentId, draftKey, level, memory, positionName, requirementDrafts, runKey, sourceFileNames]);

  useEffect(() => {
    if (!runKey || runKey === appliedRunKeyRef.current) return;
    let active = true;
    let timer: number | undefined;
    const refresh = async () => {
      if (!active) return;
      let candidate: AiRunView | null = null;
      try {
        const response = await fetch(`/api/ai-runs?runKey=${encodeURIComponent(runKey)}`, { cache: "no-store" });
        const payload = await response.json().catch(() => ({})) as { run?: AiRunView };
        candidate = response.ok && payload.run?.runKey === runKey ? payload.run : null;
      } catch {
        candidate = null;
      }
      if (!candidate && generationRun?.runKey === runKey) candidate = generationRun;
      if (!active || !candidate) return;
      setGenerationRun(candidate);
      setGenerationRequest((current) => current ?? { action: "standard", input: {}, source: "provider", workspaceVersion });
      if (candidate.status === "succeeded") {
        const standard = standardFromAiRun(candidate);
        if (standard && !applyExtractedStandard(standard, runKey, true)) setError("AI 已完成，但没有返回可编辑的任职资格等级。");
      } else if (["queued", "running", "canceling"].includes(candidate.status)) {
        timer = window.setTimeout(() => { void refresh(); }, 900);
      }
    };
    void refresh();
    return () => {
      active = false;
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [appliedRunKey, applyExtractedStandard, draftKey, generationRun, runKey, workspaceVersion]);

  async function extract() {
    if (!sourceFiles.length) return;
    const center = directory.centers.find((item) => item.id === centerId);
    const department = directory.departments.find((item) => item.id === departmentId && item.centerId === centerId);
    const position = directory.positions.find((item) => item.id === positionId && item.centerId === centerId && item.departmentId === departmentId);
    setExtracting(true); setError(""); setExtractedLabel("");
    try {
      const extracted = await Promise.all(sourceFiles.map((file) => extractQualificationMaterial(file)));
      const materials = extracted.filter((item) => item.extracted).map((item) => item.material);
      if (!materials.length) {
        throw new Error("未从所选文件中提取到可读取文字。请上传可复制文字的 PDF、DOCX、XLSX、PPTX、TXT、CSV、JSON、XML、RTF、LOG 或 EML；扫描件请先 OCR。");
      }
      const scope = {
        ...(center ? { centerId } : {}),
        ...(department ? { departmentId } : {}),
        ...(position ? { positionId } : {}),
      };
      setGenerationRun(null);
      setGenerationRequest({
        action: "standard",
        input: {
          codeReferences: qualificationCapabilityCodeReferences(standards),
          attachments: materials,
          materials,
          ...(center && department ? { jobFamily: `${center.label} / ${department.label}` } : {}),
          ...(positionName.trim() ? { position: positionName.trim() } : {}),
          ...(Object.keys(scope).length ? { scope } : {}),
          text: materials.map((material) => material.content || material.excerpt || "").join("\n\n"),
        },
        source: "provider",
        workspaceVersion,
      });
      setGenerationStartSignal((current) => current + 1);
      setExtractedLabel(`${positionName.trim() || "待识别岗位"} · AI 正在提取`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "任职资格标准提取失败。");
    } finally {
      setExtracting(false);
    }
  }

  function backfillExtractedStandard(run: AiRunView) {
    const standard = standardFromAiRun(run);
    if (!standard || !Array.isArray(standard.levels)) {
      setError("AI 已完成运行，但返回的任职资格标准无法回填。请使用原输入重试。");
      return;
    }
    if (!applyExtractedStandard(standard, run.runKey)) setError("AI 未识别到 L1—L5 任职资格等级，请补充材料或手动填写。");
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const submittedLevels = QUALIFICATION_LEVEL_CODES.flatMap((submittedLevel) => {
      const submittedRequirements = qualificationCriteriaForSubmission(requirementDrafts[submittedLevel] ?? []);
      return submittedRequirements.length
        ? [{ level: submittedLevel, summary: `${submittedLevel} 任职资格草稿`, requirements: submittedRequirements }]
        : [];
    });
    if (!centerId || !departmentId || !positionName.trim() || !submittedLevels.length) {
      setError("请选择中心和部门、填写岗位，并至少填写一项任职资格要求。");
      return;
    }
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/qualification", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create_hrbp_standard",
          baseStandardId: initialStandard?.id,
          centerId,
          departmentId,
          position: positionName.trim(),
          ...(positionId ? { positionId } : {}),
          sourceName,
          sourceNote: initialStandard
            ? `基于 ${initialStandard.version} 编辑`
            : sourceName === "AI 提取后人工确认" ? "AI 提取后人工确认" : "标准草稿",
          levels: submittedLevels,
        }),
      });
      const body = await response.json().catch(() => ({})) as Partial<ScopedQualificationCreateResponse> & { error?: string };
      if (!response.ok || !body.workspace) throw new Error(errorMessage(body, "任职资格标准草稿创建失败。"));
      clearQualificationStandardDraft(draftKey);
      onCreated({ workspace: body.workspace, access: body.access });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "任职资格标准草稿创建失败。");
    } finally {
      setBusy(false);
    }
  }

  return <FormDialog className="q-standard-editor-dialog" initialFocusRef={initialFocusRef}
    open={open} onExitComplete={onExitComplete} onClose={onClose} size="lg" busy={busy}
    title={initialStandard ? "编辑并新建版本" : "新建任职资格标准"}
    formId="q-scoped-standard-form" formClassName="q-standard-form" onSubmit={event => void submit(event)}
    submitLabel={busy ? "正在保存…" : initialStandard ? "创建新版本草稿" : "保存草稿"}>
      <div className="q-form-stage">
      <section className="q-standard-source full"><header><h3>上传任职资格标准文件</h3></header><div><input accept={supportedMaterialExtensions} aria-label="上传任职资格标准文件" multiple onChange={(event) => { const files = Array.from(event.target.files ?? []).slice(0, 5); setSourceFiles(files); setSourceFileNames(files.map((file) => file.name)); setSourceName("人力资源专员手工录入"); setExtractedLabel(""); }} ref={initialFocusRef} type="file" /><Button variant="secondary" className="q-secondary-button" disabled={!sourceFiles.length || extracting} onClick={() => void extract()} type="button">{extracting ? "正在登记…" : "AI 提取并回填"}</Button></div>{(sourceFiles.length > 0 || sourceFileNames.length > 0) && <small>{(sourceFiles.length ? sourceFiles.map((file) => file.name) : sourceFileNames).join(" · ")}{!sourceFiles.length && sourceFileNames.length ? " · 已恢复文件记录，请重新选择文件可再次提取" : ""}</small>}{extractedLabel && <p className="q-standard-extracted" role="status">{extractedLabel}</p>}{generationRun && ["queued", "running", "canceling"].includes(generationRun.status) && <p className="q-standard-memory" role="status">AI 后台提取中…</p>}</section>
      {generationRequest && <section className="q-scoped-ai-run full">
        <QualificationGenerationProvenance source={generationRequest.source} />
        <AiSurfaceLifecycle
          applyTarget={{ beforeSnapshot: { action: "standard", version: workspaceVersion }, targetId: "self", targetType: "qualification-workspace", targetVersionBefore: workspaceVersion }}
          endpoint="/api/qualification/generate"
          hidePreflight
          launchLabel="登记生成运行"
          onResult={backfillExtractedStandard}
          onRunChange={(run) => { setGenerationRun(run); setRunKey(run.runKey); updateQualificationStandardDraft(draftKey, { runKey: run.runKey }); }}
          preflight={{ ready: true, reason: "" }}
          request={generationRequest}
          startSignal={generationStartSignal}
          surface="qualification"
        />
        {generationRequest.source === "provider" && generationRun?.status === "failed" && <Button variant="secondary" className="q-secondary-button" onClick={() => {
          setGenerationRequest({ ...generationRequest, source: "rules-fallback" });
          setGenerationRun(null);
          setGenerationStartSignal((current) => current + 1);
        }} type="button">使用规则生成候选结果</Button>}
      </section>}
      <label><span>中心</span><ChoiceSelect aria-label="中心" disabled={Boolean(initialStandard)} placeholder="请选择中心" required value={centerId} options={[{ value: "", label: "请选择中心" }, ...directory.centers.map((item) => ({ value: item.id, label: item.label }))]} onValueChange={(next) => { setCenterId(next); setDepartmentId(""); setPositionId(""); }} /></label>
      <label><span>部门</span><ChoiceSelect aria-label="部门" disabled={Boolean(initialStandard) || !centerId} placeholder="请选择部门" required value={departmentId} options={[{ value: "", label: "请选择部门" }, ...departments.map((item) => ({ value: item.id, label: item.label }))]} onValueChange={(next) => { setDepartmentId(next); setPositionId(""); }} /></label>
      <label><span>岗位</span><input aria-label="岗位" disabled={Boolean(initialStandard) || !departmentId} list="q-scoped-position-options" onChange={(event) => { const nextName = event.target.value; setPositionName(nextName); setPositionId(positions.find((item) => item.label === nextName)?.id ?? ""); }} placeholder="请输入岗位名称" required value={positionName} /><datalist id="q-scoped-position-options">{positions.map((item) => <option key={item.id} value={item.label} />)}</datalist></label>
      <label><span>任职资格等级</span><ChoiceSelect aria-label="任职资格等级" value={level} options={QUALIFICATION_LEVEL_CODES.map((item) => ({ value: item, label: item }))} onValueChange={(next) => setLevel(next as typeof level)} /></label>
      <section className="q-standard-submission-model full"><header><h3>{level} 任职资格要求</h3></header><QualificationCriteriaEditor level={level} onChange={(requirements) => setRequirementDrafts((current) => ({ ...current, [level]: requirements }))} requirements={requirementDrafts[level] ?? createQualificationCriteriaDraft(level)} /></section>
      {error && <p className="qr-error full" role="alert">{error}</p>}
      </div>
  </FormDialog>;
}
