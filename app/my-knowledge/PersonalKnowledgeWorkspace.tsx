"use client";

import { flushSync } from "react-dom";
import { type FormEvent, type RefObject, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { BookOpen, FileUp, Share2, Upload } from "lucide-react";

import { fetchForgeJson } from "../ai/forgeApiClient";
import type { UserRole } from "../auth/singleUserAuth";
import { ActionBar } from "../components/ui/ActionBar";
import { Button } from "../components/ui/Button";
import { ChoiceSelect } from "../components/ui/ChoiceSelect";
import { EmptyState } from "../components/ui/EmptyState";
import { FileUploadField } from "../components/ui/FileUploadField";
import { ReadableText } from "../components/ui/ReadableText";
import { Field } from "../components/ui/Field";
import { Disclosure } from "../components/ui/Disclosure";
import { KnowledgeFocus } from "../knowledge/KnowledgeFocus";
import { knowledgeRecordId } from "../knowledge/knowledgeNavigation";
import { InlineNotice } from "../components/ui/InlineNotice";
import { SectionHeader } from "../components/ui/SectionHeader";
import { StatusTag } from "../components/ui/StatusTag";
import { type ToastTone } from "../components/ui/Toast";
import { useTransientToast } from "../components/ui/useTransientToast";
import { KnowledgeStatusButton } from "../knowledge/KnowledgeStatusButton";
import {
  extractProjectMaterial,
  supportedMaterialExtensions,
} from "../workbench/materialReader";
import type { KnowledgeItem } from "../../db/knowledgeLibrary";

export type KnowledgeNotice = { text: string; tone: ToastTone };

export function PersonalKnowledgeUploadForm({
  intakeRef, kind: controlledKind, onKindChange, saving, setSaving, onNotice, actionId = "knowledge-save-personal",
}: {
  intakeRef?: RefObject<HTMLFormElement | null>;
  actionId?: string;
  kind?: "background" | "case";
  onKindChange?: (kind: "background" | "case") => void;
  saving: boolean;
  setSaving: (saving: boolean) => void;
  onNotice: (notice: KnowledgeNotice) => void;
}) {
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
  const [fileKey, setFileKey] = useState(0);
  const [uncontrolledKind, setUncontrolledKind] = useState<"background" | "case">("background");
  const kind = controlledKind ?? uncontrolledKind;
  const setKind = (next: string) => {
    const resolved = next === "case" ? "case" : "background";
    if (controlledKind === undefined) setUncontrolledKind(resolved);
    onKindChange?.(resolved);
  };
  const [notes, setNotes] = useState("");

  function selectFile(nextFile: File | null) {
    setFile(nextFile);
    if (nextFile && intakeRef) {
      requestAnimationFrame(() =>
        intakeRef.current?.scrollIntoView({
          behavior: "smooth",
          block: "center",
        }),
      );
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!file || saving) return;
    setSaving(true);
    onNotice({ text: "正在区分材料中的事实、判断、经验与未知。", tone: "info" });
    try {
      const material = await extractProjectMaterial(file);
      const formData = new FormData();
      formData.append("file", file);
      formData.append("kind", kind);
      formData.append("notes", notes);
      formData.append("libraryScope", "personal");
      formData.append("material", JSON.stringify(material));
      const { response, data } = await fetchForgeJson<{
        error?: string;
        message?: string;
      }>("/api/knowledge/candidates", {
        method: "POST",
        body: formData,
      });
      if (!response.ok) {
        throw new Error(data.error || "个人材料保存失败，请稍后重试。");
      }
      onNotice({ text: data.message || "已保存到你的个人资料库。", tone: "success" });
      setFile(null);
      setNotes("");
      setFileKey((key) => key + 1);
      router.refresh();
    } catch (error) {
      onNotice({ text: error instanceof Error ? error.message : "个人材料保存失败，请稍后重试。", tone: "error" });
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="personal-intake" onSubmit={submit} ref={intakeRef}>
      <Field label="材料类型">
        <ChoiceSelect
          aria-label="材料类型"
          name="kind"
          value={kind}
          disabled={saving}
          onValueChange={setKind}
          options={[
            { value: "background", label: "个人背景" },
            { value: "case", label: "个人案例" },
          ]}
        />
      </Field>
      <FileUploadField
        key={fileKey}
        label="选择文件"
        name="personalKnowledgeFile"
        accept={supportedMaterialExtensions}
        typeHint="支持常用文档、表格、HTML 与纯文本"
        required
        disabled={saving}
        onFileChange={selectFile}
      />
      <Field className="personal-intake-notes" label="使用说明（可选）">
        <textarea
          onChange={(event) => setNotes(event.target.value)}
          placeholder="例如，仅用于了解本季度的招聘背景。"
          disabled={saving}
          rows={3}
          value={notes}
        />
      </Field>
      <ActionBar label="个人资料入库操作">
        <Button actionId={actionId} disabled={!file} icon={<Upload size={17} strokeWidth={1.8} />} loading={saving} type="submit" variant="primary">保存到我的资料库</Button>
      </ActionBar>
    </form>
  );
}

export function PersonalKnowledgeWorkspace({
  items,
  role,
  promotionStates,
  focus = "",
}: {
  items: KnowledgeItem[];
  role: UserRole;
  promotionStates: Record<string, "pending" | "approved" | "rejected">;
  focus?: string;
}) {
  const [message, setMessage] = useState<KnowledgeNotice | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploadExpanded, setUploadExpanded] = useState(false);
  const [uploadKind, setUploadKind] = useState<"background" | "case">("background");
  const [promotingId, setPromotingId] = useState("");
  const [casePromotionStates, setCasePromotionStates] =
    useState(promotionStates);
  useTransientToast(message?.text ?? "", message?.tone ?? "info", { key: "personal-knowledge-message" });
  const intakeRef = useRef<HTMLFormElement | null>(null);

  function openDirectUpload(nextKind: "background" | "case") {
    if (saving) return;
    flushSync(() => {
      setUploadKind(nextKind);
      setUploadExpanded(true);
    });
    const form = intakeRef.current!;
    const picker = form.querySelector<HTMLInputElement>('input[name="personalKnowledgeFile"]')!;
    picker.focus();
    picker.click();
  }

  async function promoteKnowledge(itemId: string) {
    if (promotingId) return;
    setPromotingId(itemId);
    setMessage({ text: "正在生成共享候选…", tone: "info" });
    try {
      const { response, data } = await fetchForgeJson<{
        error?: string;
        message?: string;
        candidate?: {
          status?: "pending" | "approved" | "rejected";
        };
      }>("/api/knowledge/candidates/promote", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ itemId }),
      });
      if (!response.ok) {
        if (response.status === 409 && data.candidate?.status) {
          setCasePromotionStates((current) => ({
            ...current,
            [itemId]: data.candidate!.status!,
          }));
          setMessage({ text: data.error || "这个案例已经提交过共享申请。", tone: "warning" });
          return;
        }
        throw new Error(data.error || "共享申请提交失败。");
      }
      setCasePromotionStates((current) => ({
        ...current,
        [itemId]: "pending",
      }));
      setMessage({ text: data.message || "已提交共享审核。", tone: "success" });
    } catch (error) {
      setMessage({ text: error instanceof Error ? error.message : "共享申请提交失败。", tone: "error" });
    } finally {
      setPromotingId("");
    }
  }

  if (role === "visitor") {
    return (
      <section className="knowledge-personal-panel">
        <SectionHeader index="01" title="访客不建立个人资料库" />
        <InlineNotice title="当前账号为访客">需要个人资料功能时，请申请相应账号权限。</InlineNotice>
      </section>
    );
  }

  const backgrounds = items.filter((item) => item.kind === "background");
  const cases = items.filter((item) => item.kind === "case");

  return (
    <section className="knowledge-personal-panel profile-library">
      <KnowledgeFocus focus={focus} authorizedIds={items.map(item => item.id)} />
      <SectionHeader
        actions={<><StatusTag status="neutral">{items.length} 条</StatusTag><Button actionId="knowledge-upload-direct" disabled={saving} icon={<FileUp size={17} strokeWidth={1.8} />} onClick={() => openDirectUpload("background")} variant="secondary">直接上传材料</Button></>}
        index="01"
        title={<span className="knowledge-section-title"><BookOpen aria-hidden="true" size={24} strokeWidth={1.8} />个人资料</span>}
      />
      <Disclosure motion="smooth" expanded={uploadExpanded} onExpandedChange={setUploadExpanded} label="上传个人资料">
        <PersonalKnowledgeUploadForm intakeRef={intakeRef} kind={uploadKind} onKindChange={setUploadKind} saving={saving} setSaving={setSaving} onNotice={setMessage} />
      </Disclosure>
      <PersonalKnowledgeGroup
        items={backgrounds}
        kind="background"
        onPromote={promoteKnowledge}
        onUpload={openDirectUpload}
        promotingId={promotingId}
        promotionStates={casePromotionStates}
        title="个人背景"
      />
      <PersonalKnowledgeGroup
        items={cases}
        kind="case"
        onPromote={promoteKnowledge}
        onUpload={openDirectUpload}
        promotingId={promotingId}
        promotionStates={casePromotionStates}
        title="个人案例"
      />
    </section>
  );
}

function PersonalKnowledgeGroup({
  title,
  items,
  kind,
  onUpload,
  onPromote,
  promotingId = "",
  promotionStates = {},
}: {
  title: string;
  items: KnowledgeItem[];
  kind: "background" | "case";
  onUpload: (kind: "background" | "case") => void;
  onPromote?: (id: string) => void;
  promotingId?: string;
  promotionStates?: Record<string, "pending" | "approved" | "rejected">;
}) {
  const uploadLabel = kind === "background" ? "上传背景" : "上传案例";
  return (
    <div className="personal-library-group">
      <SectionHeader actions={<><StatusTag status="neutral">{items.length} 条</StatusTag><Button actionId={`knowledge-upload-${kind}`} icon={<FileUp size={16} strokeWidth={1.8} />} onClick={() => onUpload(kind)} variant="secondary">{uploadLabel}</Button></>} headingLevel={3} title={title} />
      {items.length === 0 ? (
        <EmptyState variant="empty" title={`还没有${title}`} />
      ) : (
        <div className="personal-library-grid">
          {items.map((item) => (
            <article className="editorial-prose" key={item.id} id={knowledgeRecordId(item.id)} data-motion-detail-target="" data-motion-detail-key={`knowledge:${item.id}`} tabIndex={-1}>
              <header>
                <StatusTag status="neutral">{item.evidenceGrade}</StatusTag>
                <StatusTag status={item.status === "approved" ? "success" : "draft"}>{item.status === "approved" ? "启用" : "暂停"}</StatusTag>
              </header>
              <h4 data-motion-title="">{item.title}</h4>
              <p>{item.summary}</p>
              <details><summary>查看使用说明与边界</summary><dl>
                <div>
                  <dt>怎么用</dt>
                  <dd><ReadableText text={item.reuse} /></dd>
                </div>
                <div>
                  <dt>边界</dt>
                  <dd><ReadableText text={item.boundary} /></dd>
                </div>
              </dl></details>
              <div className="personal-card-actions">
                <KnowledgeStatusButton
                  canDelete
                  id={item.id}
                  status={item.status}
                />
                {onPromote && (
                  <Button
                    actionId={`knowledge-promote-${item.id}`}
                    className="knowledge-promote-button"
                    disabled={
                      promotingId === item.id ||
                      promotionStates[item.id] === "pending" ||
                      promotionStates[item.id] === "approved"
                    }
                    onClick={() => onPromote(item.id)}
                    icon={<Share2 size={16} strokeWidth={1.8} />}
                    variant="secondary"
                  >
                    {promotingId === item.id
                      ? "正在提交…"
                      : promotionStates[item.id] === "pending"
                        ? "站点负责人审核中"
                        : promotionStates[item.id] === "approved"
                          ? "已进入共享库"
                          : promotionStates[item.id] === "rejected"
                            ? "重新申请共享"
                            : kind === "background"
                              ? "共享到背景库"
                              : "共享到案例库"}
                  </Button>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
