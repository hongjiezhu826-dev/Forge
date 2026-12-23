"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, Check, Eye, Mail, Paperclip, Save, Send, Trash2 } from "lucide-react";
import { tenantFetch } from "../../lib/client/tenantFetch";
import {
  ACCOMMODATION_STANDARD_LINES,
  buildHandoverEmailForRecipient,
  defaultSelectedRecipientsForTrack,
  HANDOVER_RECIPIENT_META,
  HANDOVER_RECIPIENT_ORDER,
  isMarketingCenter,
  isValidHandoverEmail,
  ONBOARDING_TRACK_LABELS,
  type HandoverAttachmentSlot,
  type HandoverFieldSource,
  type HandoverFormFields,
  type HandoverRecipientConfig,
  type HandoverRecipientKey,
  type HandoverSendRecord,
  type OnboardingTrack,
} from "../../lib/recruitment/onboardingHandover";
import type { HandoverContextResponse, HandoverSendResult } from "../../db/recruitment/onboardingHandover";
import { Button } from "../components/ui/Button";
import { ChoiceSelect } from "../components/ui/ChoiceSelect";
import { DialogPresence, ModalShell } from "../components/ui/Dialog";
import { Field } from "../components/ui/Field";
import { CeramicCardSkeleton } from "../components/ui/motion/primitives";
import "./onboarding-handover.css";

const ENDPOINT = "/api/recruitment/offers/handover";
const ACCEPT_EXTENSIONS = ".docx,.doc,.xlsx,.xls,.pdf,.png,.jpg,.jpeg,.webp,.txt,.csv";
const RECIPIENT_EMAIL_HINTS = {
  draft: "已加载草稿邮箱",
  default: "已加载默认邮箱",
  feishu_directory: undefined,
  employee_record: "已从员工档案带入",
  offer: "已引用 Offer",
  directory_selection: "已从飞书通讯录选取",
};
type RecipientEmailSource = keyof typeof RECIPIENT_EMAIL_HINTS;

async function readJson<T>(response: Response): Promise<T> {
  const body = (await response.json().catch(() => null)) as { ok?: boolean; data?: T; error?: string } | null;
  if (!response.ok || !body?.ok || !body.data) {
    throw new Error(body?.error || "操作未完成，请核对信息后重试。");
  }
  return body.data;
}

function sourceHint(source?: HandoverFieldSource): string | undefined {
  if (source === "offer") return "已引用 Offer";
  if (source === "candidate") return "已引用候选人资料";
  if (source === "requisition") return "已引用岗位信息";
  if (source === "draft") return "已加载草稿";
  if (source === "default") return "已预填标准内容";
  return undefined;
}

export function OnboardingHandoverTrigger({
  applicationId,
  disabled = false,
  variant = "secondary",
  label = "发送入职交接知会",
}: {
  applicationId: string;
  disabled?: boolean;
  variant?: "primary" | "secondary";
  label?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant={variant} icon={<Send size={16} />} disabled={disabled} onClick={() => setOpen(true)}>
        {label}
      </Button>
      <DialogPresence>
        {open && (
          <OnboardingHandoverDialog
            key={applicationId}
            open
            applicationId={applicationId}
            disabled={disabled}
            onClose={() => setOpen(false)}
          />
        )}
      </DialogPresence>
    </>
  );
}

function OnboardingHandoverDialog({
  open = true,
  onExitComplete,
  applicationId,
  disabled,
  onClose,
}: {
  open?: boolean;
  onExitComplete?: () => void;
  applicationId: string;
  disabled: boolean;
  onClose: () => void;
}) {
  const [ctx, setCtx] = useState<HandoverContextResponse | null>(null);
  const [fields, setFields] = useState<HandoverFormFields | null>(null);
  const [recipients, setRecipients] = useState<Record<HandoverRecipientKey, HandoverRecipientConfig> | null>(null);
  const [recipientEmailSources, setRecipientEmailSources] = useState<Partial<Record<HandoverRecipientKey, RecipientEmailSource>>>({});
  const [selected, setSelected] = useState<ReadonlySet<HandoverRecipientKey>>(() => new Set());
  const [previewKey, setPreviewKey] = useState<HandoverRecipientKey | null>(null);
  const [confirmTargets, setConfirmTargets] = useState<HandoverRecipientKey[] | null>(null);
  const [saveAsDefaultsOnSend, setSaveAsDefaultsOnSend] = useState(false);
  const [studyPlanFiles, setStudyPlanFiles] = useState<File[]>([]);
  const [adminFiles, setAdminFiles] = useState<File[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [history, setHistory] = useState<HandoverSendRecord[]>([]);
  const studyInputRef = useRef<HTMLInputElement | null>(null);
  const adminInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    void tenantFetch(`${ENDPOINT}?applicationId=${encodeURIComponent(applicationId)}`, {
      signal: controller.signal,
      cache: "no-store",
    })
      .then(readJson<HandoverContextResponse>)
      .then((data) => {
        if (controller.signal.aborted) return;
        setCtx(data);
        setFields(data.fields);
        const byKey = Object.fromEntries(data.recipients.map((r) => [r.key, r])) as Record<
          HandoverRecipientKey,
          HandoverRecipientConfig
        >;
        setRecipients(byKey);
        setRecipientEmailSources(data.recipientEmailSources);
        setSelected(new Set(data.recommendedSelection));
        setHistory(data.history);
      })
      .catch((cause) => {
        if (!controller.signal.aborted) {
          setError(cause instanceof Error ? cause.message : "暂时无法读取入职交接清单。");
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [applicationId, open]);

  const directoryOptions = useMemo(() => ctx?.directoryContacts.map(({ name, departmentName, email }) => ({
    value: name,
    label: departmentName ? `${name} · ${departmentName}（${email}）` : `${name}（${email}）`,
  })) ?? [], [ctx]);

  const latestByRecipient = useMemo(() => {
    const map = new Map<HandoverRecipientKey, HandoverSendRecord>();
    for (const row of history) {
      if (!map.has(row.recipientKey)) map.set(row.recipientKey, row);
    }
    return map;
  }, [history]);

  const previews = useMemo(() => {
    if (!fields || !recipients) return null;
    const result = {} as Record<HandoverRecipientKey, ReturnType<typeof buildHandoverEmailForRecipient>>;
    for (const key of HANDOVER_RECIPIENT_ORDER) {
      const slot = HANDOVER_RECIPIENT_META[key].attachmentSlot;
      const names =
        slot === "studyPlan"
          ? studyPlanFiles.map((f) => f.name)
          : slot === "adminFiles"
            ? adminFiles.map((f) => f.name)
            : [];
      result[key] = buildHandoverEmailForRecipient(key, fields, recipients[key].name, names);
    }
    return result;
  }, [fields, recipients, studyPlanFiles, adminFiles]);

  const readOnly = disabled || !ctx?.canExecute;
  const marketingRequired = fields ? isMarketingCenter(fields.centerName, fields.departmentName) : false;

  function patchField<K extends keyof HandoverFormFields>(key: K, value: HandoverFormFields[K]) {
    setFields((prev) => (prev ? { ...prev, [key]: value } : prev));
  }

  function switchTrack(track: OnboardingTrack) {
    patchField("onboardingTrack", track);
    setSelected(new Set(defaultSelectedRecipientsForTrack(track)));
  }

  function patchRecipient(key: HandoverRecipientKey, patch: Partial<HandoverRecipientConfig>, source?: RecipientEmailSource) {
    setRecipients((prev) => (prev ? { ...prev, [key]: { ...prev[key], ...patch } } : prev));
    if (patch.email !== undefined) {
      setRecipientEmailSources((prev) => ({ ...prev, [key]: source }));
    }
  }

  function toggleRecipient(key: HandoverRecipientKey) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  function addFiles(slot: HandoverAttachmentSlot, list: FileList | null) {
    if (!list || list.length === 0) return;
    const incoming = Array.from(list);
    const updater = (prev: File[]) => {
      const merged = [...prev];
      for (const file of incoming) {
        if (merged.length >= 5) break;
        if (!merged.some((item) => item.name === file.name && item.size === file.size)) {
          merged.push(file);
        }
      }
      return merged;
    };
    if (slot === "studyPlan") setStudyPlanFiles(updater);
    else setAdminFiles(updater);
  }

  async function saveDraft() {
    if (!fields || !recipients || busy || readOnly) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await readJson(
        await tenantFetch(ENDPOINT, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "save_draft", applicationId, fields, recipients }),
        }),
      );
      setNotice("已保存当前补填草稿与收件邮箱。");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "草稿保存失败。");
    } finally {
      setBusy(false);
    }
  }

  async function saveDefaults() {
    if (!recipients || busy || readOnly) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await readJson(
        await tenantFetch(ENDPOINT, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "save_defaults", applicationId, recipients }),
        }),
      );
      setNotice("已将 IT / SSC / HRBP / 行政 当前邮箱保存为企业默认接收邮箱。");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "保存默认邮箱失败。");
    } finally {
      setBusy(false);
    }
  }

  function requestConfirm(targets: HandoverRecipientKey[]) {
    if (!recipients) return;
    setError("");
    setNotice("");
    if (targets.length === 0) {
      setError("请至少勾选一位接收方后再发送。");
      return;
    }
    const invalid = targets.filter((key) => !isValidHandoverEmail(recipients[key].email));
    if (invalid.length > 0) {
      setError(
        `请先为以下接收方填写有效邮箱：${invalid.map((k) => HANDOVER_RECIPIENT_META[k].roleLabel).join("、")}。`,
      );
      return;
    }
    setConfirmTargets(targets);
  }

  async function executeSend() {
    if (!fields || !recipients || !confirmTargets || confirmTargets.length === 0 || busy || readOnly) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const form = new FormData();
      form.append(
        "payload",
        JSON.stringify({
          action: "send",
          applicationId,
          recipientKeys: confirmTargets,
          fields,
          recipients,
          saveAsDefaults: saveAsDefaultsOnSend,
        }),
      );
      for (const file of studyPlanFiles) form.append("studyPlanFiles", file);
      for (const file of adminFiles) form.append("adminFiles", file);
      const outcome = await readJson<HandoverSendResult>(
        await tenantFetch(ENDPOINT, { method: "POST", body: form }),
      );
      setHistory(outcome.history);
      setConfirmTargets(null);
      if (outcome.failedCount === 0 && outcome.uncertainCount === 0) {
        setNotice(`已成功向 ${outcome.sentCount} 位接收方独立发送入职前信息交接邮件。`);
      } else {
        const failedNames = outcome.results
          .filter((r) => r.status !== "sent")
          .map((r) => `${r.recipientName}（${r.errorMessage || r.status}）`)
          .join("；");
        setError(`发送完成：成功 ${outcome.sentCount} 位，异常 ${outcome.failedCount + outcome.uncertainCount} 位。${failedNames}`);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "知会邮件发送失败。");
    } finally {
      setBusy(false);
    }
  }

  const selectedList = HANDOVER_RECIPIENT_ORDER.filter((k) => selected.has(k));

  return (
    <ModalShell
      open={open}
      onExitComplete={onExitComplete}
      onClose={onClose}
      busy={busy}
      title="入职前信息交接清单 · 一键知会"
      description={fields && [fields.candidateName, fields.positionTitle].filter(Boolean).join(" · ")}
      className="ros-handover-dialog"
      secondary={
        confirmTargets ? (
          <Button disabled={busy} onClick={() => setConfirmTargets(null)}>
            返回核对
          </Button>
        ) : (
          <div className="ros-handover-footer-left">
            <Button variant="quiet" size="small" icon={<Save size={15} />} disabled={busy || readOnly || !fields} onClick={() => void saveDraft()}>
              保存草稿
            </Button>
            <Button variant="secondary" size="small" icon={<Mail size={15} />} disabled={busy || readOnly || !recipients} onClick={() => void saveDefaults()}>
              保存默认邮箱
            </Button>
          </div>
        )
      }
      primary={
        confirmTargets ? (
          <Button variant="primary" icon={<Check size={16} />} loading={busy} disabled={readOnly} onClick={() => void executeSend()}>
            确认逐一发送（{confirmTargets.length} 位）
          </Button>
        ) : (
          <Button
            variant="primary"
            icon={<Send size={16} />}
            disabled={busy || readOnly || !ctx?.eligible || !ctx.senderMailbox.configured || selectedList.length === 0}
            onClick={() => requestConfirm(selectedList)}
          >
            一键发送已选（{selectedList.length} 位）
          </Button>
        )
      }
    >
      {loading && <CeramicCardSkeleton label="正在读取 Offer 与交接清单信息…" />}
      {error && (
        <div role="alert" className="ros-handover-banner is-danger">
          <span>{error}</span>
        </div>
      )}
      {notice && (
        <div role="status" className="ros-handover-banner is-success">
          <span>{notice}</span>
        </div>
      )}

      {!loading && ctx && fields && recipients && previews && (
        <>
          {!ctx.eligible && (
            <div role="status" className="ros-handover-banner is-warning">
              <div className="ros-handover-banner__copy">
                <strong>当前申请暂未满足发信前提</strong>
                <span>{ctx.ineligibleReason}</span>
              </div>
            </div>
          )}

          <div className={`ros-handover-banner ${ctx.senderMailbox.configured ? "" : "is-warning"}`}>
            <div className="ros-handover-banner__copy">
              <strong>
                {ctx.senderMailbox.configured
                  ? `发件邮箱：${ctx.senderMailbox.email}`
                  : "当前账号尚未连接飞书邮箱，暂无法发送知会邮件"}
              </strong>
              {!ctx.senderMailbox.configured && (
                <span>请先在「简历收件箱」连接当前账号的飞书邮箱后再发信。</span>
              )}
            </div>
            {ctx.daysUntilReport !== null && (
              <span className={`ros-handover-tag ${ctx.autoUrgent ? "is-warning" : "is-brand"}`}>
                {ctx.daysUntilReport <= 0 ? "已到或临近报到日" : `距报到约 ${ctx.daysUntilReport} 天`}
              </span>
            )}
          </div>

          {confirmTargets ? (
            <section className="ros-handover-confirm" aria-label="确认发送交接知会">
              <h4>请二次核对即将独立发出的 {confirmTargets.length} 封交接邮件</h4>
              <ul>
                {confirmTargets.map((key) => {
                  const meta = HANDOVER_RECIPIENT_META[key];
                  const target = recipients[key];
                  const missing = previews[key].missingFields;
                  const slot = meta.attachmentSlot;
                  const files = slot === "studyPlan" ? studyPlanFiles : slot === "adminFiles" ? adminFiles : [];
                  return (
                    <li key={key}>
                      <div>
                        <strong>
                          {meta.roleLabel} · {target.name}
                        </strong>{" "}
                        <span>（{target.email}）</span>
                        {files.length > 0 && (
                          <span className="ros-handover-tag is-brand">附件 {files.length} 个</span>
                        )}
                      </div>
                      <div className="ros-handover-card__badges">
                        <span className="ros-handover-tag">
                          {meta.includesSalary ? "含薪资结构" : "不含薪资"}
                        </span>
                        {missing.length > 0 && (
                          <span className="ros-handover-tag is-warning">尚缺：{missing.join("、")}</span>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
              <label className="ros-handover-checkbox">
                <input
                  type="checkbox"
                  checked={saveAsDefaultsOnSend}
                  onChange={(event) => setSaveAsDefaultsOnSend(event.target.checked)}
                />
                同时将本次 IT / SSC / HRBP / 行政 的邮箱保存为企业默认接收邮箱
              </label>
            </section>
          ) : (
            <>
              <section className="ros-handover-section">
                <div className="ros-handover-section__head">
                  <div>
                    <h3>1. 核对引用信息与补填缺失项</h3>
                  </div>
                  <div className="ros-handover-track-bar" role="group" aria-label="入职路径">
                    {(["headquarters", "headquarters_transit", "overseas_direct"] as const).map((track) => (
                      <Button
                        key={track}
                        size="small"
                        variant={fields.onboardingTrack === track ? "primary" : "secondary"}
                        disabled={busy || readOnly}
                        onClick={() => switchTrack(track)}
                      >
                        {ONBOARDING_TRACK_LABELS[track]}
                      </Button>
                    ))}
                  </div>
                </div>

                {fields.urgentOnboarding && (
                  <div className="ros-handover-banner is-warning">
                    <div className="ros-handover-banner__copy">
                      <strong>
                        <AlertTriangle size={14} aria-hidden="true" /> 已启用「紧急入职」标注
                      </strong>
                    </div>
                  </div>
                )}

                <div className="ros-handover-grid">
                  <Field label="候选人姓名" helper={sourceHint(ctx.fieldSources.candidateName)} required>
                    <input
                      value={fields.candidateName}
                      onChange={(e) => patchField("candidateName", e.target.value)}
                      disabled={busy || readOnly}
                    />
                  </Field>
                  <Field label="入职中心" helper={sourceHint(ctx.fieldSources.centerName)}>
                    <input
                      value={fields.centerName}
                      onChange={(e) => patchField("centerName", e.target.value)}
                      placeholder="例如：营销中心 / 制造中心"
                      disabled={busy || readOnly}
                    />
                  </Field>
                  <Field label="入职部门" helper={sourceHint(ctx.fieldSources.departmentName)} required>
                    <input
                      value={fields.departmentName}
                      onChange={(e) => patchField("departmentName", e.target.value)}
                      disabled={busy || readOnly}
                    />
                  </Field>
                  <Field label="入职岗位" helper={sourceHint(ctx.fieldSources.positionTitle)} required>
                    <input
                      value={fields.positionTitle}
                      onChange={(e) => patchField("positionTitle", e.target.value)}
                      disabled={busy || readOnly}
                    />
                  </Field>
                  <Field label="手机号码" helper={sourceHint(ctx.fieldSources.candidatePhone)} required>
                    <input
                      value={fields.candidatePhone}
                      onChange={(e) => patchField("candidatePhone", e.target.value)}
                      placeholder="用于飞书账号开通与入职联系"
                      disabled={busy || readOnly}
                    />
                  </Field>
                  <Field
                    label={marketingRequired ? "英文名（营销中心必填）" : "英文名（仅营销中心人员）"}
                    required={marketingRequired}
                  >
                    <input
                      value={fields.englishName}
                      onChange={(e) => patchField("englishName", e.target.value)}
                      placeholder={marketingRequired ? "营销中心必填，用于开通邮箱" : "非营销中心可留空"}
                      disabled={busy || readOnly}
                    />
                  </Field>
                  <Field label="报到时间" helper={sourceHint(ctx.fieldSources.reportAt)} required>
                    <input
                      value={fields.reportAt}
                      onChange={(e) => patchField("reportAt", e.target.value)}
                      placeholder="例如：2026-12-15 09:00"
                      disabled={busy || readOnly}
                    />
                  </Field>
                  <Field label="报到地点" helper={sourceHint(ctx.fieldSources.reportLocation)} required>
                    <input
                      value={fields.reportLocation}
                      onChange={(e) => patchField("reportLocation", e.target.value)}
                      placeholder="例如：总部所在地总部 / 泰国基地"
                      disabled={busy || readOnly}
                    />
                  </Field>
                  <Field label="工位安排（SSC）">
                    <input
                      value={fields.workstationArrangement}
                      onChange={(e) => patchField("workstationArrangement", e.target.value)}
                      placeholder="例如：总部 A 栋 3 楼 308 工位"
                      disabled={busy || readOnly}
                    />
                  </Field>

                  <Field
                    label="薪资结构及金额（仅发给 SSC / HRBP）"
                    helper={sourceHint(ctx.fieldSources.salarySummary)}
                    className="ros-handover-span-all"
                  >
                    <input
                      value={fields.salarySummary}
                      onChange={(e) => patchField("salarySummary", e.target.value)}
                      placeholder="已自动汇总 Offer 薪资结构，可按需补充"
                      disabled={busy || readOnly}
                    />
                  </Field>
                  <Field label="薪资发放方式（仅发给 SSC / HRBP）">
                    <input
                      value={fields.salaryPaymentMethod}
                      onChange={(e) => patchField("salaryPaymentMethod", e.target.value)}
                      placeholder="例如：每月 15 日银行卡代发"
                      disabled={busy || readOnly}
                    />
                  </Field>
                  <Field label="试用期学习计划表说明（仅发给 SSC / HRBP）" className="ros-handover-span-all">
                    <textarea
                      value={fields.studyPlanText}
                      onChange={(e) => patchField("studyPlanText", e.target.value)}
                      placeholder="填写试用期学习计划要点，或在下方上传《试用期学习计划表》附件"
                      disabled={busy || readOnly}
                    />
                  </Field>

                  {fields.onboardingTrack === "headquarters" && (
                    <Field label="总部所在地报到物资（发给行政）" className="ros-handover-span-all">
                      <input
                        value={fields.officeSupplyKit}
                        onChange={(e) => patchField("officeSupplyKit", e.target.value)}
                        disabled={busy || readOnly}
                      />
                    </Field>
                  )}
                  {fields.onboardingTrack === "headquarters_transit" && (
                    <>
                      <Field label="抵达总部所在地时间（发给行政）" required>
                        <input
                          value={fields.arrivalTime}
                          onChange={(e) => patchField("arrivalTime", e.target.value)}
                          placeholder="例如：2026-12-14 18:30"
                          disabled={busy || readOnly}
                        />
                      </Field>
                      <Field label="总部所在地停留时长（发给行政）" required>
                        <input
                          value={fields.stayDuration}
                          onChange={(e) => patchField("stayDuration", e.target.value)}
                          placeholder="例如：5 天"
                          disabled={busy || readOnly}
                        />
                      </Field>
                    </>
                  )}
                  {fields.onboardingTrack === "overseas_direct" && (
                    <>
                      <Field label="海外出发时间（发给行政）" required>
                        <input
                          value={fields.departureTime}
                          onChange={(e) => patchField("departureTime", e.target.value)}
                          placeholder="例如：2026-12-18 10:00"
                          disabled={busy || readOnly}
                        />
                      </Field>
                      <Field label="行程起止地（发给行政）" required>
                        <input
                          value={fields.routeOriginDestination}
                          onChange={(e) => patchField("routeOriginDestination", e.target.value)}
                          placeholder="例如：上海浦东 → 曼谷素万那普"
                          disabled={busy || readOnly}
                        />
                      </Field>
                    </>
                  )}

                  <div className="ros-handover-span-all ros-handover-check-row">
                    <label className="ros-handover-checkbox">
                      <input
                        type="checkbox"
                        checked={fields.needsVisa}
                        disabled={busy || readOnly}
                        onChange={(e) => patchField("needsVisa", e.target.checked)}
                      />
                      如需办理签证（向行政同步签证办理资料清单）
                    </label>
                    <label className="ros-handover-checkbox">
                      <input
                        type="checkbox"
                        checked={fields.urgentOnboarding}
                        disabled={busy || readOnly}
                        onChange={(e) => patchField("urgentOnboarding", e.target.checked)}
                      />
                      标注为紧急入职（距报到不足 3 天自动勾选）
                    </label>
                  </div>

                  {fields.needsVisa && (
                    <Field label="签证办理资料清单说明（仅发给行政）" className="ros-handover-span-all">
                      <textarea
                        value={fields.visaChecklistNote}
                        onChange={(e) => patchField("visaChecklistNote", e.target.value)}
                        placeholder="说明已收集资料及提交时间，并可在下方上传签证附件"
                        disabled={busy || readOnly}
                      />
                    </Field>
                  )}

                  {fields.urgentOnboarding && (
                    <Field label="当前入职确认状态（紧急入职同步内部各接收方）" className="ros-handover-span-all">
                      <input
                        value={fields.urgentStatusNote}
                        onChange={(e) => patchField("urgentStatusNote", e.target.value)}
                        placeholder="例如：候选人已回签 Offer，背调与 IT 电脑采买并行推进中"
                        disabled={busy || readOnly}
                      />
                    </Field>
                  )}

                  <Field label="候选人入职携带资料（发给候选人）" className="ros-handover-span-all">
                    <textarea
                      value={fields.candidateBringItems}
                      onChange={(e) => patchField("candidateBringItems", e.target.value)}
                      disabled={busy || readOnly}
                    />
                  </Field>
                  <Field label="给候选人的其他入职提示（发给候选人）" className="ros-handover-span-all">
                    <input
                      value={fields.candidateOtherInfo}
                      onChange={(e) => patchField("candidateOtherInfo", e.target.value)}
                      placeholder="例如：园区报到门禁指引、接站联系人或着装说明（选填）"
                      disabled={busy || readOnly}
                    />
                  </Field>
                </div>

                <div className="ros-handover-files">
                  <div className="ros-handover-file-box">
                    <strong>试用期学习计划表附件（仅发给 SSC / HRBP）</strong>
                    <small>支持 Word / Excel / PDF / 图片，单文件 ≤ 10MB，最多 5 个。</small>
                    <input
                      ref={studyInputRef}
                      type="file"
                      accept={ACCEPT_EXTENSIONS}
                      multiple
                      hidden
                      onChange={(e) => {
                        addFiles("studyPlan", e.target.files);
                        e.target.value = "";
                      }}
                    />
                    <div>
                      <Button
                        size="small"
                        variant="secondary"
                        icon={<Paperclip size={14} />}
                        disabled={busy || readOnly}
                        onClick={() => studyInputRef.current?.click()}
                      >
                        选择学习计划表文件
                      </Button>
                    </div>
                    {studyPlanFiles.length > 0 && (
                      <ul className="ros-handover-file-list">
                        {studyPlanFiles.map((file, idx) => (
                          <li key={`${file.name}-${idx}`} className="ros-handover-file-chip">
                            <span>{file.name}</span>
                            <Button
                              variant="quiet"
                              size="small"
                              aria-label={`移除 ${file.name}`}
                              icon={<Trash2 size={13} />}
                              onClick={() => setStudyPlanFiles((prev) => prev.filter((_, i) => i !== idx))}
                            >
                              移除
                            </Button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  <div className="ros-handover-file-box">
                    <strong>行政专属附件（身份证正面 / 护照首页 / 签证资料）</strong>
                    <input
                      ref={adminInputRef}
                      type="file"
                      accept={ACCEPT_EXTENSIONS}
                      multiple
                      hidden
                      onChange={(e) => {
                        addFiles("adminFiles", e.target.files);
                        e.target.value = "";
                      }}
                    />
                    <div>
                      <Button
                        size="small"
                        variant="secondary"
                        icon={<Paperclip size={14} />}
                        disabled={busy || readOnly}
                        onClick={() => adminInputRef.current?.click()}
                      >
                        选择行政证件/签证文件
                      </Button>
                    </div>
                    {adminFiles.length > 0 && (
                      <ul className="ros-handover-file-list">
                        {adminFiles.map((file, idx) => (
                          <li key={`${file.name}-${idx}`} className="ros-handover-file-chip">
                            <span>{file.name}</span>
                            <Button
                              variant="quiet"
                              size="small"
                              aria-label={`移除 ${file.name}`}
                              icon={<Trash2 size={13} />}
                              onClick={() => setAdminFiles((prev) => prev.filter((_, i) => i !== idx))}
                            >
                              移除
                            </Button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>

                <details className="ros-handover-standards">
                  <summary>查看随行政邮件附带的《公司住宿标准》全文</summary>
                  <p>{ACCOMMODATION_STANDARD_LINES.join("\n")}</p>
                </details>
              </section>

              <section className="ros-handover-section">
                <div className="ros-handover-section__head">
                  <div>
                    <h3>2. 接收方清单与独立邮箱配置（共 6 类）</h3>
                  </div>
                  <div className="ros-handover-card__actions">
                    <Button
                      size="small"
                      variant="quiet"
                      disabled={busy}
                      onClick={() => setSelected(new Set(defaultSelectedRecipientsForTrack(fields.onboardingTrack)))}
                    >
                      按当前路径推荐勾选
                    </Button>
                    <Button
                      size="small"
                      variant="quiet"
                      disabled={busy}
                      onClick={() => setSelected(new Set(HANDOVER_RECIPIENT_ORDER))}
                    >
                      全选
                    </Button>
                  </div>
                </div>

                <div className="ros-handover-recipients">
                  {HANDOVER_RECIPIENT_ORDER.map((key) => {
                    const meta = HANDOVER_RECIPIENT_META[key];
                    const target = recipients[key];
                    const emailSource = recipientEmailSources[key];
                    const isChecked = selected.has(key);
                    const preview = previews[key];
                    const latest = latestByRecipient.get(key);
                    const isPreviewOpen = previewKey === key;
                    return (
                      <article key={key} className={`ros-handover-card ${isChecked ? "is-selected" : ""}`}>
                        <div className="ros-handover-card__top">
                          <label className="ros-handover-checkbox ros-handover-card__title">
                            <input
                              type="checkbox"
                              checked={isChecked}
                              disabled={busy || readOnly}
                              onChange={() => toggleRecipient(key)}
                            />
                            <strong>{meta.roleLabel}</strong>
                          </label>
                          <div className="ros-handover-card__badges">
                            <span className="ros-handover-tag">{meta.slaLabel}</span>
                            <span className={`ros-handover-tag ${meta.includesSalary ? "is-brand" : ""}`}>
                              {meta.includesSalary ? "含薪资" : "不含薪资"}
                            </span>
                            {latest && (
                              <span
                                className={`ros-handover-tag ${
                                  latest.status === "sent"
                                    ? "is-success"
                                    : latest.status === "uncertain"
                                      ? "is-warning"
                                      : "is-danger"
                                }`}
                              >
                                {latest.status === "sent"
                                  ? "已发送"
                                  : latest.status === "uncertain"
                                    ? "待核实"
                                    : "上次失败"}
                              </span>
                            )}
                          </div>
                        </div>

                        <p className="ros-handover-card__scope">
                          {meta.scopeNote} · {meta.helperNote}
                        </p>

                        <div className="ros-handover-card__inputs">
                          {key !== "candidate" && directoryOptions.length > 0 && (
                            <ChoiceSelect
                              className="ros-handover-card__directory"
                              aria-label={`从飞书通讯录选择或更换${meta.roleLabel}接收人`}
                              placeholder="从飞书通讯录选择/更换"
                              options={directoryOptions}
                              value=""
                              disabled={busy || readOnly}
                              onValueChange={(value) => {
                                const contact = ctx.directoryContacts.find(({ name }) => name === value);
                                if (!contact) return;
                                patchRecipient(key, {
                                  name: key === "manager" ? contact.name : `${meta.roleLabel} ${contact.name}`,
                                  email: contact.email,
                                }, "directory_selection");
                              }}
                            />
                          )}
                          <Field label="接收人称呼">
                            <input
                              value={target.name}
                              onChange={(e) => patchRecipient(key, { name: e.target.value })}
                              disabled={busy || readOnly}
                            />
                          </Field>
                          <Field
                            label="接收邮箱"
                            required={isChecked}
                            helper={key !== "candidate" && emailSource ? RECIPIENT_EMAIL_HINTS[emailSource] : undefined}
                          >
                            <input
                              type="email"
                              value={target.email}
                              onChange={(e) => patchRecipient(key, { email: e.target.value })}
                              placeholder="请输入收件人邮箱"
                              disabled={busy || readOnly}
                            />
                          </Field>
                        </div>

                        {preview.missingFields.length > 0 && (
                          <p className="ros-handover-card__missing">
                            待补填项：{preview.missingFields.join("、")}
                          </p>
                        )}

                        <div className="ros-handover-card__foot">
                          <span className="ros-handover-card__scope">
                            {latest
                              ? `最近发往 ${latest.toEmail}（${new Date(latest.sentAt).toLocaleString("zh-CN")}）`
                              : "尚未发送"}
                          </span>
                          <div className="ros-handover-card__actions">
                            <Button
                              size="small"
                              variant="quiet"
                              icon={<Eye size={14} />}
                              onClick={() => setPreviewKey(isPreviewOpen ? null : key)}
                            >
                              {isPreviewOpen ? "收起预览" : "预览邮件"}
                            </Button>
                            <Button
                              size="small"
                              variant="secondary"
                              icon={<Send size={14} />}
                              disabled={busy || readOnly || !ctx.eligible || !ctx.senderMailbox.configured}
                              onClick={() => requestConfirm([key])}
                            >
                              仅发此人
                            </Button>
                          </div>
                        </div>

                        {isPreviewOpen && (
                          <div className="ros-handover-preview">
                            <p className="ros-handover-preview__subject">主题：{preview.subject}</p>
                            <pre>{preview.text}</pre>
                          </div>
                        )}
                      </article>
                    );
                  })}
                </div>
              </section>
            </>
          )}
        </>
      )}
    </ModalShell>
  );
}
