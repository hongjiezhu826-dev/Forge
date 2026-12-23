"use client";

import { DateInput } from "../components/ui/DateInput";
import { ReadableText } from "../components/ui/ReadableText";
import { X, ArrowRight, ArrowLeft, Download, Check, RefreshCw } from "lucide-react";
import {useEffect, useId, useRef, useState, type ReactNode} from "react";
import {tenantFetch} from "../../lib/client/tenantFetch";
import type {FieldKey, TemplateKind} from "../../lib/recruitmentOffer/contract";
import type {OfferDeliveryInput, OfferDeliveryView, OfferSourceMatches} from "../../lib/recruitmentOffer/delivery";
import {OFFER_FIELD_LABELS} from "../../lib/recruitmentOffer/preparation";
import {Button} from "../components/ui/Button";
import {ChoiceSelect} from "../components/ui/ChoiceSelect";
import {Field} from "../components/ui/Field";
import {Checkbox} from "../components/ui/SelectionControls";
import {AlertDialog, Drawer, OverlayBody, OverlayFooter, OverlayHeader, OverlayMessageIcon} from "../components/ui/Dialog";
import {SectionHeader} from "../components/ui/SectionHeader";
import {ForgeSealMark, ForgeStampButton} from "../components/ui/motion/primitives";
import "./recruitment-offer-delivery.css";

type Source = OfferSourceMatches["items"][number];
const statusLabels: Record<OfferDeliveryView["status"], string> = {draft: "待提交站点负责人审批", pending_owner: "等待负责人审批", approved: "负责人已批准", rejected: "负责人已退回", sending: "正在发送", sent: "已发送，等待候选人确认", uncertain: "发送结果待核对", accepted: "候选人已接受", declined: "候选人已拒绝", revoked: "本版本已撤销"};
const moneyKeys = ["probationMonthly", "regularMonthly", "probationBase", "probationPerformance", "regularBase", "regularPerformance", "overseasDailyAllowance"] as const;
type SupplementalKey = "candidateEmail" | "department" | "reportTo" | "workLocation" | "contactName" | "contactPhone" | "contactEmail";
const endpoint = "/api/recruitment/offers/delivery";

async function read<T>(response: Response): Promise<T> {
  const body = await response.json() as {ok?: boolean; data?: T; error?: string; message?: string; code?: string};
  if (!response.ok || !body.ok || !body.data) throw Object.assign(new Error(body.error || body.message || "操作未完成，请重试。"), {code: body.code});
  return body.data;
}
function download(item: OfferDeliveryView) {
  const bytes = Uint8Array.from(atob(item.documentBase64), char => char.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([bytes], {type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document"}));
  const anchor = document.createElement("a"); anchor.href = url; anchor.download = item.filename;
  document.body.appendChild(anchor); anchor.click(); anchor.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function OfferDownloadButton({item, busy}: {item: OfferDeliveryView; busy: boolean}) {
  return <Button icon={<Download size={16} strokeWidth={1.8}/>} disabled={busy} onClick={() => download(item)}>下载本版本 DOCX</Button>;
}

function formatLocalDatetimeMinute(date: Date): string {
  const pad = (part: number) => String(part).padStart(2, "0");
  return `${String(date.getFullYear()).padStart(4, "0")}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function addWorkdaysAt18(base: Date, workdays: number): string {
  const next = new Date(base.getTime());
  let remaining = workdays;
  while (remaining > 0) {
    next.setDate(next.getDate() + 1);
    const day = next.getDay();
    if (day !== 0 && day !== 6) remaining -= 1;
  }
  next.setHours(18, 0, 0, 0);
  return formatLocalDatetimeMinute(next);
}

function addHoursRounded(base: Date, hours: number): string {
  const ms = base.getTime() + hours * 3_600_000;
  const rounded = new Date(Math.ceil(ms / 60_000) * 60_000);
  return formatLocalDatetimeMinute(rounded);
}

function localReportTime(value: string | undefined): string {
  // A date without a time still needs HR input; do not invent midnight.
  if (!value || !/^\d{4}-\d\d-\d\d[T ]\d\d:\d\d/.test(value)) return "";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  const pad = (part: number) => String(part).padStart(2, "0");
  const seconds = date.getSeconds() || date.getMilliseconds()
    ? `:${pad(date.getSeconds())}${date.getMilliseconds() ? `.${String(date.getMilliseconds()).padStart(3, "0")}` : ""}` : "";
  return `${String(date.getFullYear()).padStart(4, "0")}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}${seconds}`;
}

type DeliveryProps = {applicationId: string; canPrepare?:boolean; prepareRequested?:boolean; currentUsername?:string; target?:{id:string;version:number}; onChanged?: () => void; initialSource?: Source; leadingActions?: ReactNode; trailingActions?: ReactNode};
export function RecruitmentOfferDelivery(props: DeliveryProps) {
  return <OfferDeliveryPanel key={`${props.applicationId}:${props.initialSource?.instanceCode || ""}`} {...props}/>;
}
function OfferDeliveryPanel({applicationId, onChanged, initialSource, canPrepare=true, currentUsername, target, prepareRequested, leadingActions, trailingActions}: DeliveryProps) {
  const formId = useId();
  const [items, setItems] = useState<OfferDeliveryView[]>([]), [sources, setSources] = useState<Source[]>(initialSource ? [initialSource] : []);
  const [templateKind, setTemplateKind] = useState<TemplateKind>("social");
  const [sourceCode, setSourceCode] = useState(initialSource?.instanceCode || "");
  const [manualDraft, setManualDraft] = useState<Partial<Record<FieldKey, string>>>({});
  const [sourceNotice, setSourceNotice] = useState("");
  const [error, setError] = useState(""), [notice, setNotice] = useState("");
  const [busy, setBusy] = useState("load"), [dirty, setDirty] = useState(false);
  const [sendNeedsReview, setSendNeedsReview] = useState(false);
  const [mailNeedsConfiguration, setMailNeedsConfiguration] = useState(false);
  const [refreshRevision, setRefreshRevision] = useState(0);
  const request = useRef<AbortController | null>(null);
  const [open, setOpen] = useState(Boolean(initialSource));
  const handledTarget = useRef('');
  const originalTarget = target?.id || '';
  const originalVersion = target?.version;
  const [step, setStep] = useState<1 | 2 | 3>(initialSource ? 2 : 1);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [replyExpiresAt, setReplyExpiresAt] = useState("");
  const [replyExpiryError, setReplyExpiryError] = useState("");
  const replyExpiryInputRef = useRef<HTMLInputElement | null>(null);
  const mutationBusy = Boolean(busy && !["load", "sources"].includes(busy));
  const latest = items[0];
  const revision = latest && ["draft", "pending_owner", "approved"].includes(latest.status) ? latest : undefined;
  const preparationBlocked = sendNeedsReview || Boolean(latest && (["sending", "sent", "uncertain", "accepted"].includes(latest.status) || (latest.status === "declined" && !latest.canPrepareReplacement)));

  useEffect(() => {
    const controller = new AbortController(); request.current = controller;
    void tenantFetch(`${endpoint}?applicationId=${encodeURIComponent(applicationId)}`, {signal: controller.signal, cache: "no-store"})
      .then(response => read<{items: OfferDeliveryView[]}>(response)).then(data => {if (!controller.signal.aborted) {setItems(data.items); setSendNeedsReview(false); setError("");
        const current=data.items[0], key=originalTarget+':'+originalVersion;
        if (prepareRequested && canPrepare && !originalTarget && handledTarget.current!=='prepare') {
          handledTarget.current='prepare';
          if (!current || ['revoked','rejected'].includes(current.status) || current.canPrepareReplacement) {setStep(1);setOpen(true);}
          else if(current.canSubmit) {restoreSavedPreparation(current);setStep(3);setOpen(true);}
        }
        if (originalTarget && handledTarget.current!==key) {
          handledTarget.current=key;
          if(current?.id!==originalTarget || current.version!==originalVersion) setNotice('通知书状态或版本已更新，请核对当前记录。');
          else if(current.canSubmit && canPrepare) {restoreSavedPreparation(current);setStep(3);setOpen(true);}
        }}})
      .catch(cause => {if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "无法读取录用通知书记录。");})
      .finally(() => {if (!controller.signal.aborted) {request.current = null; setBusy("");}});
    return () => {controller.abort(); request.current?.abort();};
  }, [applicationId, refreshRevision, originalTarget, originalVersion, canPrepare, prepareRequested]);

  function refreshRecords() {
    if (request.current) return;
    setBusy("load"); setRefreshRevision(current => current + 1);
  }
  const refreshButton = <Button icon={<RefreshCw size={16}/>} disabled={Boolean(busy)} onClick={refreshRecords}>刷新记录</Button>;

  async function findSources() {
    if (request.current) return;
    const controller = new AbortController(); request.current = controller;
    setBusy("sources"); setError(""); setSources([]); setSourceCode(""); setSourceNotice("");
    try {
      const data = await read<OfferSourceMatches>(await tenantFetch(`/api/recruitment/offers/sources?applicationId=${encodeURIComponent(applicationId)}`, {signal: controller.signal, cache: "no-store"}));
      if (!controller.signal.aborted) {setSources(data.items); setSourceNotice(data.items.length ? `找到 ${data.items.length} 份匹配审批。${data.truncated ? "查询范围有限，如未找到请核对姓名、电话和审批时间。" : ""}` : "未找到近 90 天同名同电话的已通过审批，请核对候选人姓名、电话和审批时间。");}
    } catch (cause) {if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "无法查找审批。");}
    finally {if (request.current === controller) {request.current = null; setBusy("");}}
  }
  async function perform(input: OfferDeliveryInput) {
    if (request.current) return;
    const controller = new AbortController(); request.current = controller;
    setBusy(input.action); setError(""); setReplyExpiryError(""); setNotice(""); setMailNeedsConfiguration(false);
    try {
      const updated = await read<OfferDeliveryView>(await tenantFetch(endpoint, {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify(input), signal: controller.signal}));
      if (!controller.signal.aborted) {
        setItems(current => [updated, ...current.filter(item => item.id !== updated.id)]);
        setDirty(false);
        if (input.action === "prepare") {
          if (updated.status === 'approved') setOpen(false);
          else setStep(3);
        }
        if (input.action === "submit") setOpen(false);
        setNotice(input.action === "prepare" ? updated.approvalBasis === 'feishu_final_document' ? '已核对飞书批准的终稿，制单人可发送本版本。' : "通知书已生成，请核对文档后提交站点负责人审批。" : "操作已记录。");
        onChanged?.();
      }
    } catch (cause) {if (!controller.signal.aborted) {
      setMailNeedsConfiguration(Boolean(cause && typeof cause === "object" && "code" in cause && cause.code === "OFFER_MAIL_NOT_CONFIGURED"));
      if (input.action === 'send' && cause && typeof cause === 'object' && 'code' in cause && cause.code === 'OFFER_APPROVAL_RECHECK_FAILED') {
        setItems(current=>current.map(item=>item.id===input.offerId ? {...item,canSend:false}:item));
        setError(cause instanceof Error ? cause.message : '请核对飞书审批，邮件尚未发送。');
      } else if (input.action === "send") {
        setSendNeedsReview(true);
        setItems(current => current.map(item => item.id === input.offerId ? {...item, canSend: false} : item));
        setError("发送请求的最终状态未确认，请刷新记录核对后再操作；此页已暂停重复发送。");
      } else {
        const message = cause instanceof Error ? cause.message : "操作未完成，请重试。";
        const code = cause && typeof cause === "object" && "code" in cause ? String(cause.code) : "";
        if (input.action === "prepare" && (code === "OFFER_EXPIRY_PAST" || code === "OFFER_EXPIRY_INVALID")) {
          setReplyExpiryError(message);
          replyExpiryInputRef.current?.focus();
        }
        setError(message);
      }
    }}
    finally {if (request.current === controller) {request.current = null; setBusy("");}}
  }
  function cancelRead() {request.current?.abort(); request.current = null; setBusy("");}
  const mutation = (item: OfferDeliveryView, action: OfferDeliveryInput["action"], comment?: string) => perform({action, applicationId, offerId: item.id, expectedVersion: item.version, comment});
  const selectedSource = sources.find(item => item.instanceCode === sourceCode);
  const prefill = selectedSource?.values ?? {};
  const prefillCount = Object.keys(prefill).length;
  // User edits (including an explicit blank) take precedence. Untouched fields
  // always follow the current approval, so old automatic values cannot leak.
  const fieldValue = (key: FieldKey) => manualDraft[key] ?? (key === "reportAt" ? localReportTime(prefill[key]) : prefill[key] ?? (key === "probationMonths" ? "3" : ""));
  const editField = (key: FieldKey, value: string) => setManualDraft(current => ({...current, [key]: value}));
  function restoreSavedPreparation(saved: OfferDeliveryView) {
    setTemplateKind(saved.templateKind);
    setSourceCode(saved.source.instanceCode);
    setSources(current => [{instanceCode: saved.source.instanceCode, approvalCode: saved.source.approvalCode, approvalName: "已关联录用审批", approvedAt: saved.source.approvedAt, candidateName: saved.candidateName, positionTitle: saved.values.positionTitle || "已保存岗位", values: saved.values}, ...current.filter(source => source.instanceCode !== saved.source.instanceCode)]);
    const edits: Partial<Record<FieldKey, string>> = {};
    for (const key of saved.manualFields || []) if (saved.values[key] !== undefined) edits[key] = key === "reportAt" ? localReportTime(saved.values[key]) : saved.values[key];
    setManualDraft(edits);
    setReplyExpiresAt(localReportTime(saved.expiresAt));
    setReplyExpiryError("");
  }
  function discard() {
    setTemplateKind("social"); setSourceCode(""); setManualDraft({}); setReplyExpiresAt(""); setReplyExpiryError(""); setError(""); setDirty(false); setStep(1);
  }
  function closePreparation() {
    if (mutationBusy) return;
    if (["load", "sources"].includes(busy)) cancelRead();
    if (dirty) setConfirmDiscard(true); else setOpen(false);
  }
  const renderField = (key: SupplementalKey) => <Field key={key} label={OFFER_FIELD_LABELS[key]} required><input name={`manual-${key}`} type={key.toLowerCase().includes("email") ? "email" : "text"} maxLength={300} value={fieldValue(key)} onChange={event => editField(key, event.target.value)} disabled={Boolean(busy)}/></Field>;
  const configurationLink = error && mailNeedsConfiguration && <p><a href="/recruitment?view=inbox" target="_blank" rel="noopener noreferrer">配置当前账号的飞书邮箱</a></p>;
  const editable = canPrepare && !preparationBlocked && (!revision || !currentUsername || revision.issuerUsername.toLowerCase() === currentUsername.toLowerCase());
  const editButton = <Button variant={latest?.canSend || latest?.canApprove ? 'quiet':'secondary'} disabled={Boolean(busy)} onClick={() => {
    if (latest && !latest.canPrepareReplacement && !sourceCode && !dirty && !initialSource) restoreSavedPreparation(latest);
    setStep(latest?.canSubmit && !dirty ? 3 : sourceCode ? 2 : 1); setOpen(true);
  }}>{latest?.canSubmit ? '预览并提交' : '准备通知书'}</Button>;
  const secondaryEdit = Boolean(revision && ['approved','pending_owner'].includes(revision.status) && !revision.invalidReason);
  return <section className="ros-offer-delivery">
    {(!open || leadingActions || trailingActions) && <div className="ros-offer-delivery__toolbar" role="group" aria-label="录用通知书操作">
      {(!open || leadingActions) && <div className="ros-offer-delivery__toolbar-leading">
        {leadingActions}
        {!open && latest?.documentBase64 && <OfferDownloadButton item={latest} busy={Boolean(busy)}/>}
        {!open && refreshButton}
      </div>}
      {trailingActions && <div className="ros-offer-delivery__toolbar-trailing">{trailingActions}</div>}
    </div>}
    <SectionHeader headingLevel={3} title="录用通知书" actions={editable && (secondaryEdit
      ? <details className="ros-offer-delivery__options"><summary>版本操作</summary><div className="ros-offer-delivery__options-panel">{editButton}</div></details> : editButton)}/>
    {!open && <>{error && <p role="alert">{error}</p>}{configurationLink}{notice && <p role="status">{notice}</p>}</>}
    {busy === "load" && <p role="status">正在读取录用通知书记录…</p>}
    {busy === "load" && <Button icon={<X size={16} strokeWidth={1.8}/>}  onClick={cancelRead}>取消读取</Button>}
    {!latest && !busy && <p className="ros-offer-delivery__empty">尚未准备通知书。</p>}
    {latest && <OfferVersion key={`${latest.id}-${latest.version}-${refreshRevision}`} item={latest} historical={false} busy={Boolean(busy)} dirty={dirty} hideSubmit onAction={(action, comment) => void mutation(latest, action, comment)}/>}
    {items.length > 1 && <details className="ros-offer-delivery__history"><summary>历史版本 · {items.length - 1}</summary>{items.slice(1).map(item => <OfferVersion key={`${item.id}-${item.version}`} item={item} historical busy={Boolean(busy)} dirty={false} onAction={() => undefined}/>)}</details>}
    <Drawer motion="smooth" open={open} ariaLabel="准备录用通知书" className="ros-offer-preparation" closeOnBackdrop={!mutationBusy} closeOnEscape={!mutationBusy} onClose={closePreparation}>
      <OverlayHeader title="准备录用通知书"
        description={selectedSource && [selectedSource.candidateName, selectedSource.positionTitle].filter(Boolean).join(" · ")}
        actions={open && refreshButton} onClose={closePreparation} closeDisabled={mutationBusy}/>
      <OverlayBody><div className="ros-offer-preparation__content">
      <ol className="ros-offer-preparation__steps" aria-label="准备进度">{["选择审批", "核对信息", "预览并提交"].map((label, index) => <li key={label} aria-current={step === index + 1 ? "step" : undefined}><span>{index + 1}</span>{label}</li>)}</ol>
      {error && <p role="alert">{error}</p>}{configurationLink}{notice && <p role="status">{notice}</p>}
      {step === 1 && <div className="ros-offer-preparation__body">
        <div className="ros-offer-delivery__actions"><Button disabled={Boolean(busy)} loading={busy === "sources"} onClick={() => void findSources()}>查找已通过的录用审批</Button>{busy === "sources" && <Button icon={<X size={16} strokeWidth={1.8}/>}  onClick={cancelRead}>取消读取</Button>}</div>
        {sourceNotice && <p role="status">{sourceNotice}</p>}
        <Field label="通知书类型"><ChoiceSelect aria-label="通知书类型" value={templateKind} disabled={Boolean(busy)} options={[{value: "social", label: "社招"}, {value: "campus", label: "校招"}]} onValueChange={next => {setTemplateKind(next as TemplateKind); setDirty(true);}}/></Field>
        <Field label="已通过的录用审批" required><ChoiceSelect aria-label="已通过的录用审批" value={sourceCode} disabled={Boolean(busy) || !sources.length} placeholder="请选择匹配审批" options={[{value: "", label: "请选择匹配审批"}, ...sources.map(source => ({value: source.instanceCode, label: `${source.candidateName} · ${source.positionTitle} · ${new Date(source.approvedAt).toLocaleDateString("zh-CN")}`}))]} onValueChange={next => {setSourceCode(next); setDirty(true);}}/></Field>
      </div>}
      {step === 2 && sourceCode && <form id={formId} className="ros-offer-preparation__body" onChange={() => setDirty(true)} onSubmit={event => {
        event.preventDefault(); const form = new FormData(event.currentTarget);
        const manualValues: Partial<Record<FieldKey, string>> = {};
        for (const [key, value] of form.entries()) {
          const text = String(value).trim();
          if (!key.startsWith("manual-") || !text) continue;
          if (key === "manual-reportAt") {
            const parsedReport = new Date(text);
            if (!Number.isFinite(parsedReport.getTime())) {
              setError("报到日期与时间格式无效，请重新选择有效的日期和时间。");
              return;
            }
            manualValues.reportAt = parsedReport.toISOString();
          } else {
            manualValues[key.slice(7) as FieldKey] = text;
          }
        }
        const parsedExpiry = replyExpiresAt.trim() ? new Date(replyExpiresAt) : null;
        if (!parsedExpiry || !Number.isFinite(parsedExpiry.getTime())) {
          const msg = "请选择有效的候选人回复截止时间。";
          setReplyExpiryError(msg);
          setError(msg);
          replyExpiryInputRef.current?.focus();
          return;
        }
        void perform({action: "prepare", applicationId, templateKind, instanceCode: sourceCode, manualValues, replyExpiresAt: parsedExpiry.toISOString(), ...(revision ? {offerId: revision.id, expectedVersion: revision.version} : {})});
      }}>
        <p className="ros-offer-prefill-note">已回填 {prefillCount} 个审批字段。</p>
        <fieldset><legend>公司与报到</legend><div className="ros-offer-delivery__grid">
          <Field label="录用公司名称" required><input name="manual-companyName" maxLength={200} required value={fieldValue("companyName")} onChange={event => editField("companyName", event.target.value)} disabled={Boolean(busy)}/></Field>
          {(["department", "reportTo", "workLocation"] as const).map(renderField)}
          <Field label="报到日期与时间" required><DateInput name="manual-reportAt" type="datetime-local" step="any" value={fieldValue("reportAt")} onValueChange={dateValue => editField("reportAt", dateValue)} disabled={Boolean(busy)}/></Field>
          <Field
            label="候选人回复截止时间"
            required
            error={replyExpiryError || undefined}
            helper={<span className="ros-offer-expiry-helper">
              {!replyExpiryError && replyExpiresAt.trim() && Number.isFinite(Date.parse(replyExpiresAt)) && Date.parse(replyExpiresAt) <= Date.now() && (
                <span className="ros-offer-expiry-warning">所选时间早于或等于当前时间，请改选稍后时间。</span>
              )}
              <span className="ros-offer-expiry-presets">
                <Button type="button" variant="quiet" size="small" disabled={Boolean(busy)} onClick={() => { setReplyExpiresAt(addWorkdaysAt18(new Date(), 3)); if (replyExpiryError && error === replyExpiryError) setError(""); setReplyExpiryError(""); setDirty(true); }}>+3 工作日 18:00</Button>
                <Button type="button" variant="quiet" size="small" disabled={Boolean(busy)} onClick={() => { setReplyExpiresAt(addHoursRounded(new Date(), 24)); if (replyExpiryError && error === replyExpiryError) setError(""); setReplyExpiryError(""); setDirty(true); }}>+24 小时</Button>
              </span>
            </span>}
          ><DateInput ref={replyExpiryInputRef} name="replyExpiresAt" type="datetime-local" min={formatLocalDatetimeMinute(new Date(Date.now() + 60_000))} required value={replyExpiresAt} onValueChange={dateValue => { setReplyExpiresAt(dateValue); if (replyExpiryError && error === replyExpiryError) setError(""); setReplyExpiryError(""); }} disabled={Boolean(busy)}/></Field>
        </div></fieldset>
        <fieldset><legend>收件与联系</legend><div className="ros-offer-delivery__grid">{(["candidateEmail", "contactName", "contactPhone", "contactEmail"] as const).map(renderField)}</div></fieldset>
        <fieldset><legend>薪资与试用期</legend><div className="ros-offer-delivery__grid">
          {templateKind === "social" && <Field label={OFFER_FIELD_LABELS.probationMonths} required><input name="manual-probationMonths" type="number" min="0" max="6" step="1" value={fieldValue("probationMonths")} onChange={event => editField("probationMonths", event.target.value)} disabled={Boolean(busy)}/></Field>}
          {moneyKeys.filter(key => templateKind === "social" ? !["probationMonthly", "regularMonthly"].includes(key) : !["probationBase", "probationPerformance", "regularBase", "regularPerformance"].includes(key)).map(key => <Field key={key} label={`${OFFER_FIELD_LABELS[key]}（元）`} required><input name={`manual-${key}`} inputMode="decimal" pattern="(?:0|[1-9][0-9]*)(?:[.][0-9]{1,2})?" value={fieldValue(key)} onChange={event => editField(key, event.target.value)} disabled={Boolean(busy)}/></Field>)}
        </div></fieldset>
        {revision && <p>重新生成会建立新版本，旧版本的批准将失效。</p>}
      </form>}
      {step === 3 && latest && <div className="ros-offer-preparation__body">
        <OfferVersion key={`${latest.id}-${latest.version}`} item={latest} historical={false} busy={Boolean(busy)} dirty={dirty} preview hideSubmit
          onAction={(action, comment) => void mutation(latest, action, comment)}/></div>}
      </div></OverlayBody>
      <OverlayFooter secondary={step === 1 ? <Button disabled={mutationBusy} onClick={closePreparation}>取消</Button>
        : <Button icon={<ArrowLeft size={16}/>} disabled={Boolean(busy)} onClick={() => {
          if (step === 3 && latest && !dirty) restoreSavedPreparation(latest);
          setStep(step === 3 ? 2 : 1);
        }}>{step === 3 ? "返回修改" : "上一步：选择审批"}</Button>}
        primary={step === 1 ? <Button icon={<ArrowRight size={16}/>} variant="primary" disabled={Boolean(busy) || !sourceCode} onClick={() => setStep(2)}>下一步：核对信息</Button>
        : step === 2 ? <Button type="submit" form={formId} variant="primary" disabled={Boolean(busy) || preparationBlocked} loading={busy === "prepare"}>{revision ? "重新生成通知书" : "生成通知书预览"}</Button>
        : latest?.canSubmit ? <Button icon={<Check size={16}/>} variant="primary" disabled={Boolean(busy) || dirty} onClick={() => void mutation(latest, "submit")}>提交站点负责人审批</Button>
        : undefined}/>
    </Drawer>
    <AlertDialog motion="smooth" open={confirmDiscard} ariaLabel="放弃未保存的修改？" className="forge-dialog" onClose={() => setConfirmDiscard(false)}>
      <OverlayHeader title="放弃未保存的修改？" leading={<OverlayMessageIcon tone="danger" />} onClose={() => setConfirmDiscard(false)}/>
      <OverlayBody><p>本次未生成的填写内容将被清除。</p></OverlayBody>
      <OverlayFooter secondary={<Button onClick={() => setConfirmDiscard(false)}>继续编辑</Button>}
        primary={<Button variant="danger" onClick={() => {discard(); setConfirmDiscard(false); setOpen(false);}}>放弃并关闭</Button>}/>
    </AlertDialog>
  </section>;
}

function OfferVersion({item, historical, busy, dirty, onAction, hideSubmit = false, preview = false}: {hideSubmit?: boolean; preview?: boolean; item: OfferDeliveryView; historical: boolean; busy: boolean; dirty: boolean; onAction: (action: OfferDeliveryInput["action"], comment?: string) => void}) {
  const [confirmed, setConfirmed] = useState(false);
  const blocked = busy || historical || dirty;
  const sealed = Boolean(item.sentAt) || item.status === "accepted";
  return <article className="ros-offer-version" data-sealed={sealed ? "true" : undefined}>
    <ForgeSealMark visible={sealed} animated={false} text={item.status === "accepted" ? "已接受 · OFFER" : "已签发 · OFFER"} />
    <header className="ros-offer-version__head">
      <div className="ros-offer-version__headline">
        <h4>{historical ? "历史版本 · " : ""}{item.status === 'approved' && item.approvalBasis === 'feishu_final_document' ? '飞书已批准本版本' : statusLabels[item.status]}</h4>
        {item.approvalBasis === 'feishu_final_document' && <p className="ros-offer-version__note">批准来源：飞书录用审批 {item.source.instanceCode} · 已核对终稿附件</p>}
        {item.sentAt && <p className="ros-offer-version__note">已发送：<time dateTime={item.sentAt}>{new Date(item.sentAt).toLocaleString('zh-CN')}</time></p>}
        {item.respondedAt && <p className="ros-offer-version__note">候选人{item.status==='declined'?'拒绝':'接受'}于 <time dateTime={item.respondedAt}>{new Date(item.respondedAt).toLocaleString('zh-CN')}</time></p>}
      </div>
      {(historical || preview) && item.documentBase64 && <OfferDownloadButton item={item} busy={busy}/>}
    </header>
    <dl className="ros-offer-version__meta"><div><dt>候选人</dt><dd>{item.candidateName}</dd></div><div><dt>收件邮箱</dt><dd>{item.candidateEmail}</dd></div><div><dt>录用公司</dt><dd>{item.values.companyName || "待核对"}</dd></div><div><dt>回复截止</dt><dd>{new Date(item.expiresAt).toLocaleString("zh-CN")}</dd></div></dl>
    {!sealed && item.ownerComment && <div className="ros-offer-version__comment"><b>审批意见：</b><ReadableText text={item.ownerComment} /></div>}
    {!sealed && item.invalidReason && <p role="alert">{item.invalidReason}</p>}
    {item.status === "uncertain" && <p role="status">请由站点负责人核对实际邮件投递结果；确认处理前不可再次发送。</p>}
    {!historical && <div className="ros-offer-delivery__actions">
      {item.canSubmit && !hideSubmit && <Button icon={<Check size={16} strokeWidth={1.8}/>} disabled={blocked} onClick={() => onAction("submit")}>提交站点负责人审批</Button>}
      {item.canApprove && !preview && <form onSubmit={event => {event.preventDefault(); const data = new FormData(event.currentTarget); onAction(String(data.get("decision")) as "approve" | "reject", String(data.get("comment") || ""));}}><Field label="审批决定"><ChoiceSelect aria-label="审批决定" name="decision" defaultValue="approve" disabled={blocked} options={[{value: "approve", label: "批准本版本"}, {value: "reject", label: "退回修改"}]}/></Field><Field label="审批意见"><textarea name="comment" maxLength={1000} disabled={blocked}/></Field><Button icon={<Check size={16} strokeWidth={1.8}/>} variant="primary" type="submit" disabled={blocked}>提交审批决定</Button></form>}
      {item.canSend && !preview && item.status === "approved" && <div className="ros-offer-delivery__send"><Checkbox className="ros-offer-delivery__confirm" checked={confirmed} disabled={blocked} onCheckedChange={setConfirmed} label="已核对收件邮箱、录用公司及本版本通知书，确认发送。"/><ForgeStampButton label="发送本版本录用通知书" ariaLabel="发送本版本录用通知书" stampedLabel="已落章发送" sealText="发" allowClickConfirm loading={busy} disabled={blocked || !confirmed} onConfirm={() => onAction("send")} /></div>}
      {item.canRevoke && !preview && <details className="ros-offer-version__disclosure ros-offer-version__disclosure--danger" open={item.status === 'uncertain' || item.status === 'sending' || undefined}><summary>{item.status === 'uncertain' || item.status === 'sending' ? '核对本次送达' : '撤销与说明'}</summary><div className="ros-offer-version__disclosure-body"><form onSubmit={event => {event.preventDefault(); onAction("revoke", String(new FormData(event.currentTarget).get("reason")));}}><Field label={item.status === "uncertain" || item.status === "sending" ? "实际投递核对结果与撤销原因" : "撤销原因"} required><textarea name="reason" maxLength={1000} disabled={blocked} required/></Field><Button type="submit" variant="danger" disabled={blocked}>{item.status === "uncertain" || item.status === "sending" ? "已核对邮件发送结果后撤销" : "撤销本版本"}</Button></form></div></details>}
    </div>}
    {dirty && !historical && <p className="ros-offer-version__note">准备信息已有修改，请重新生成并提交站点负责人审批，或放弃本次修改。</p>}
  </article>;
}
