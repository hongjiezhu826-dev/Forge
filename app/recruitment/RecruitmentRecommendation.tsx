"use client";

import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { FileText, RefreshCw, Send, UsersRound, X } from 'lucide-react';
import { tenantFetch } from '../../lib/client/tenantFetch';
import { useOverlayQueryParam } from '../../lib/client/useOverlayQueryParam';
import { RECOMMENDATION_FIELDS, type RecommendationDepartment, type RecommendationDetail, type RecommendationFields, type RecommendationRecipient, type SuggestedInterviewDraft } from '../../lib/recruitment/recommendationTypes';
import { useDialogs } from '../components/DialogProvider';
import { Button, ButtonLink, IconButton } from '../components/ui/Button';
import { Drawer, ModalShell, OverlayBody, OverlayHeader } from '../components/ui/Dialog';
import { Field } from '../components/ui/Field';
import { PersonAvatar } from '../components/ui/PersonAvatar';
import { Checkbox } from '../components/ui/SelectionControls';
import { Tab, Tabs } from '../components/ui/Tabs';
import { CeramicCardSkeleton, CeramicSkeleton } from '../components/ui/motion/primitives';
import { RecommendationRecipientPicker } from './RecommendationRecipientPicker';
import { RecommendationReply, type RecommendationReplyDecision } from './RecommendationReply';
import './recruitment-recommendation.css';

const emptyFields = () => Object.fromEntries(RECOMMENDATION_FIELDS.map(({ key }) => [key, ''])) as RecommendationFields;
const statusLabels = { pending: '待发送', sending: '正在发送', sent: '已发送', failed: '发送失败', skipped: '已停止', uncertain: '发送结果待核实' };
const recommendationHref = (id: string) => '/recruitment/recommendations/' + encodeURIComponent(id);
type ResumeDocument = Pick<RecommendationDetail['documents'][number], 'id' | 'originalName' | 'contentType' | 'size'>;
type SendRequest = RecommendationFields & { applicationId: string; idempotencyKey: string; recipientUserIds: string[]; documentIds: string[] };
class RecommendationApiError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}
async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await tenantFetch(path, init);
  const body = await response.json() as { ok?: boolean; error?: string; data?: T };
  if (!response.ok || !body.ok) throw new RecommendationApiError(body.error || '暂时无法完成操作，请重试。', response.status);
  return body.data as T;
}
export async function loadScheduleReceipt(applicationId: string, recommendationId: string, recipientId: string, signal: AbortSignal) {
  const detail = await request<RecommendationDetail>(`/api/recruitment/recommendations/${encodeURIComponent(recommendationId)}`, {signal});
  const reply = detail.recipients.find(person => person.userId === recipientId)?.reply;
  if (!detail.isSender || !detail.canSchedule || detail.id !== recommendationId || detail.applicationId !== applicationId || !reply?.suggestedInterviewDraft) throw new Error("该回执当前无法用于安排面试。");
  return reply.suggestedInterviewDraft;
}
export async function loadApplicationAvailability(applicationId: string, signal: AbortSignal) {
  const {recommendations} = await request<{recommendations: RecommendationDetail[]}>(`/api/recruitment/recommendations?applicationId=${encodeURIComponent(applicationId)}`, {signal});
  const times = recommendations.filter(item => item.applicationId === applicationId && item.isSender && item.canSchedule)
    .flatMap(item => item.recipients.flatMap(person => person.reply?.decision === 'arrange_interview' && person.reply.availableTime.trim() ? [person.reply.availableTime.trim()] : []));
  return [...new Set(times)];
}
const nameOf = (person: RecommendationRecipient) => person.displayName.trim() || '姓名待同步';
const dateOf = (value: string) => new Date(value).toLocaleString('zh-CN', { hour12: false });
const sizeOf = (value: number) => value >= 1024 * 1024 ? `${(value / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.ceil(value / 1024))} KB`;
const fileErrors: Record<string, string> = { FILE_MISSING: '简历原件已不可用。', FILE_CONTENT_CHANGED: '简历原件已变更，请重新核对。', FILE_SIZE_INVALID: '简历文件为空或超过 20 MB，无法发送。', NO_LONGER_ELIGIBLE: '相关权限或招聘状态已变更，已停止发送。', API_99991672: '飞书应用权限不足，请管理员检查附件上传权限是否已开通并发布。' };
const fileError = (code: string) => fileErrors[code] || '请核对飞书应用权限、接收人绑定及消息记录。';

export function RecommendationContent({ fields }: { fields: RecommendationFields }) {
  return <dl className="ros-recommendation-fields">{RECOMMENDATION_FIELDS.map(({ key, label }) => <div key={key} data-field={key}><dt>{label}</dt><dd>{fields[key]}</dd></div>)}</dl>;
}

function RejectRecommendation({detail,reason,version,onUpdated}:{detail:RecommendationDetail;reason:string;version:number;onUpdated?:(detail:RecommendationDetail)=>void}) {
  const dialogs=useDialogs();
  const [busy,setBusy]=useState(false),[message,setMessage]=useState('');
  const [completed,setCompleted]=useState(false);
  async function confirm() {
    if (!await dialogs.confirm({title:'确认淘汰'+detail.candidateName+'？',description:reason,confirmLabel:'确认淘汰',tone:'danger'})) return;
    setBusy(true);setMessage('');
    try {
      const response=await tenantFetch('/api/recruitment-os',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({
        action:'transition_application',id:detail.applicationId,toStage:'rejected',reason,evidence:'经理筛选回执：'+reason,
        version,idempotencyKey:'reject-recommendation:'+detail.id
      })});
      if (!response.ok) {
        const { error } = await response.json() as { error?: string };
        throw new Error(error || '淘汰未完成，请刷新应聘记录。');
      }
      setCompleted(true);setMessage('已记录淘汰决定。');onUpdated?.({...detail,canReject:false,canSchedule:false});
    } catch(error) {setMessage(error instanceof Error?error.message:'淘汰未完成。');}
    finally {setBusy(false);}
  }
  return <>{!completed && <Button disabled={busy} onClick={()=>void confirm()}>根据回执确认淘汰</Button>}{message && <p role="status">{message}</p>}</>;
}

export function RecommendationDetailView({ detail, initialReply, onUpdated, onSchedule, standalone, headerAction }: { detail: RecommendationDetail; initialReply?: RecommendationReplyDecision; onUpdated?: (detail: RecommendationDetail) => void; onSchedule?: (draft: SuggestedInterviewDraft) => void; standalone?: boolean; headerAction?: ReactNode }) {
  const legacyFields = ([{ key: 'reason', label: '推荐原因' }, { key: 'stability', label: '稳定性' }, { key: 'professionalism', label: '专业性' }, { key: 'overallAbility', label: '综合能力' }] as const).filter(({ key }) => detail[key]?.trim());
  return <article className="ros-recommendation-record">
    <header>
      <div className="ros-recommendation-record__identity">
        <PersonAvatar name={detail.candidateName} size="md" />
        <div><h3>{detail.candidateName} · {detail.positionTitle}</h3><p>{detail.senderDisplayName || detail.senderUsername} 推荐于 {dateOf(detail.createdAt)}</p></div>
      </div>
      {headerAction && <div className="ros-recommendation-record__action">{headerAction}</div>}
    </header>
    <RecommendationContent fields={detail} />
    {legacyFields.length > 0 && <section className="ros-recommendation-legacy" aria-label="历史推荐补充意见"><h4>历史推荐补充意见</h4><dl className="ros-recommendation-fields">{legacyFields.map(({ key, label }) => <div key={key}><dt>{label}</dt><dd>{detail[key]}</dd></div>)}</dl></section>}
    <div className="ros-recommendation-support">
      <section className="ros-recommendation-docs-section" aria-label="本次推荐的简历">
        <h4>相关简历</h4>
        {detail.documents.length ? <ul className="ros-recommendation-doc-chips">{detail.documents.map(doc => <li key={doc.id}><a href={doc.downloadPath}><FileText size={15} aria-hidden="true" /><span>{doc.originalName}</span></a></li>)}</ul> : <p className="ros-recommendation-empty-note">本次推荐未附简历文件。</p>}
      </section>
      <section className="ros-recommendation-recipients-section" aria-label="接收人与筛选回执">
        <h4>接收人与筛选回执</h4>
        <ul className="ros-recommendation-deliveries">{detail.recipients.map(person => <li key={person.userId}>
          <div className="ros-recommendation-delivery-head">
            <span className="ros-recommendation-recipient"><PersonAvatar name={nameOf(person)} size="sm" /><span>{nameOf(person)}</span></span>
            <span data-status={person.status}>{detail.attachmentMode === 'file' ? '推荐意见：' : ''}{statusLabels[person.status]}</span>
          </div>
          {person.status === 'sent' && person.sentAt && <small className="ros-recommendation-delivery-time">{dateOf(person.sentAt)}</small>}
          {Boolean(person.attachments?.length) && <ul className="ros-recommendation-file-deliveries" aria-label={`${nameOf(person)}的附件发送状态`}>{person.attachments?.map(file => <li key={file.documentId}><span><FileText size={14} aria-hidden="true" /><span>{file.originalName}</span></span><span data-status={file.status}>{statusLabels[file.status]}</span>{file.status === 'sent' && file.sentAt && <small>{dateOf(file.sentAt)}</small>}{['failed', 'skipped', 'uncertain'].includes(file.status) && <small>{fileError(file.errorCode)}</small>}</li>)}</ul>}
          {detail.isSender && detail.canReject && detail.applicationVersion && person.reply?.suggestedRejectDraft && <RejectRecommendation detail={detail} reason={person.reply.suggestedRejectDraft.reason} version={detail.applicationVersion} onUpdated={onUpdated}/>}
          <RecommendationReply recommendationId={detail.id} recipient={person} initialDecision={initialReply} onUpdated={onUpdated} />
          {standalone && detail.isSender && detail.canSchedule && person.reply?.suggestedInterviewDraft && <a href={'/recruitment?' + new URLSearchParams({view: 'applications', applicationId: detail.applicationId, recommendationId: detail.id, recipientId: person.userId}).toString()}>根据回执安排面试</a>}
          {detail.isSender && detail.canSchedule && person.reply?.suggestedInterviewDraft && onSchedule && <Button size="small" onClick={() => onSchedule(person.reply!.suggestedInterviewDraft!)}>根据回执安排面试</Button>}
        </li>)}</ul>
      </section>
    </div>
  </article>;
}

export function RecruitmentRecommendation({ applicationId, candidateName, positionTitle, disabled, renderTrigger, onSchedule }: { applicationId: string; candidateName: string; positionTitle: string; disabled: boolean; renderTrigger?: (open: () => void) => ReactNode; onSchedule?: (draft: SuggestedInterviewDraft) => void }) {
  const dialogs = useDialogs();
  const formId = useId();
  const detailOverlay = useOverlayQueryParam('recommendation');
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState('compose');
  const [review, setReview] = useState(false);
  const [fields, setFields] = useState(emptyFields);
  const [selected, setSelected] = useState<string[]>([]);
  const [documents, setDocuments] = useState<ResumeDocument[]>([]);
  const [selectedDocumentIds, setSelectedDocumentIds] = useState<string[]>([]);
  const documentSelectionInitialized = useRef(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [departments, setDepartments] = useState<RecommendationDepartment[]>([]);
  const [recipients, setRecipients] = useState<RecommendationRecipient[]>([]);
  const [directoryReady, setDirectoryReady] = useState(true);
  const [configured, setConfigured] = useState(false);
  const [history, setHistory] = useState<RecommendationDetail[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const [unconfirmed, setUnconfirmed] = useState(false);
  const [submitted, setSubmitted] = useState<string>();
  const pending = useRef<SendRequest | null>(null);
  const [returnFocus, setReturnFocus] = useState<HTMLElement | null>(null);
  const sendingRef = useRef(false);
  const [loadVersion, setLoadVersion] = useState(0);
  const loadHistory = useCallback(async (signal?: AbortSignal) => {
    const result = await request<{ recommendations: RecommendationDetail[] }>(`/api/recruitment/recommendations?applicationId=${encodeURIComponent(applicationId)}`, { signal });
    return result.recommendations;
  }, [applicationId]);
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    void Promise.all([
      request<{ configured: boolean; directoryReady: boolean; departments?: RecommendationDepartment[]; recipients: RecommendationRecipient[] }>(`/api/recruitment/recommendations/recipients?applicationId=${encodeURIComponent(applicationId)}`, { signal: controller.signal }),
      loadHistory(controller.signal),
      request<{ documents: ResumeDocument[] }>(`/api/recruitment/recommendations/documents?applicationId=${encodeURIComponent(applicationId)}`, { signal: controller.signal }),
    ]).then(([people, records, files]) => { if (!controller.signal.aborted) {
      setConfigured(people.configured); setDirectoryReady(people.directoryReady); setDepartments(Array.isArray(people.departments) ? people.departments : []); setRecipients(people.recipients); setHistory(records); setDocuments(files.documents);
      if (!documentSelectionInitialized.current) { setSelectedDocumentIds(files.documents.map(file => file.id)); documentSelectionInitialized.current = true; }
    } }).catch(cause => { if (!controller.signal.aborted) setLoadError(cause instanceof Error ? cause.message : '加载失败，请重试。'); }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [open, loadVersion, loadHistory, applicationId]);
  const reload = () => { setLoading(true); setLoadError(''); setLoadVersion(value => value + 1); };
  useEffect(() => {
    if (!open || !history.some(item => item.recipients.some(person => ['pending', 'sending'].includes(person.status) || person.attachments?.some(file => ['pending', 'sending'].includes(file.status))))) return;
    const controller = new AbortController();
    const timer = setInterval(() => { if (document.visibilityState === 'visible') void loadHistory(controller.signal).then(records => { if (!controller.signal.aborted) setHistory(records); }).catch(() => {}); }, 5000);
    return () => { clearInterval(timer); controller.abort(); };
  }, [open, history, loadHistory]);
  const close = async () => {
    if (sendingRef.current) return;
    if (unconfirmed) { setOpen(false); return; }
    if ((selected.length || Object.values(fields).some(Boolean)) && !(await dialogs.confirm({ title: '放弃这次推荐草稿？', description: '未发送的推荐意见将清除。', confirmLabel: '放弃草稿' }))) return;
    setPickerOpen(false); setOpen(false); setFields(emptyFields()); setSelected([]); setReview(false); setError(''); setDocuments([]); setSelectedDocumentIds([]); documentSelectionInitialized.current = false; pending.current = null;
  };
  const send = async () => {
    if (disabled || sendingRef.current) return;
    const payload = pending.current ?? { ...fields, applicationId, recipientUserIds: selected, documentIds: selectedDocumentIds, idempotencyKey: crypto.randomUUID() };
    pending.current = payload;
    sendingRef.current = true; setSending(true); setError('');
    try {
      const detail = await request<RecommendationDetail>('/api/recruitment/recommendations', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
      setHistory(current => [detail, ...current.filter(item => item.id !== detail.id)]);
      setSubmitted(detail.id); setTab('history'); setFields(emptyFields()); setSelected([]); setReview(false); setUnconfirmed(false); pending.current = null;
    } catch (cause) {
      const uncertain = unconfirmed || !(cause instanceof RecommendationApiError) || cause.status >= 500;
      setUnconfirmed(uncertain);
      if (!uncertain) pending.current = null;
      setError(uncertain ? '暂未确认提交结果。请核实本次提交，系统会沿用同一请求，避免重复发送。' : cause.message);
    } finally { sendingRef.current = false; setSending(false); }
  };
  const chosen = recipients.filter(person => selected.includes(person.userId));
  const chosenDocuments = documents.filter(file => selectedDocumentIds.includes(file.id));
  const locked = disabled || sending || unconfirmed;
  const openRecommendation = () => { if (disabled) return; setReturnFocus(document.activeElement instanceof HTMLElement ? document.activeElement : null); setLoading(true); setLoadError(''); setOpen(true); };
  return <>
    {renderTrigger ? renderTrigger(openRecommendation) : <Button icon={<Send size={16} />} disabled={disabled} onClick={openRecommendation}>推荐简历</Button>}
    <ModalShell open={open} title="简历推荐" description={candidateName + " · " + positionTitle} className="ros-recommendation-dialog"
      closeOnBackdrop={false} busy={sending} onClose={() => void close()} onExitComplete={() => { if (returnFocus?.isConnected && !returnFocus.closest('[inert]') && !returnFocus.matches(':disabled')) returnFocus.focus({ preventScroll: true }); }}
      secondary={tab === 'compose' && review && !unconfirmed
        ? <Button disabled={locked} onClick={() => { setReview(false); setError(''); }}>返回修改</Button>
        : <Button disabled={sending} onClick={() => void close()}>{unconfirmed || tab === 'history' ? '返回' : '取消'}</Button>}
      primary={tab !== 'compose' ? undefined : review
        ? <Button variant="primary" icon={<Send size={16} />} loading={sending} disabled={disabled || loading || Boolean(loadError)} onClick={() => void send()}>{unconfirmed ? '核实本次提交' : '确认发送飞书'}</Button>
        : <Button variant="primary" type="submit" form={formId} disabled={locked || loading || Boolean(loadError) || !configured || !recipients.length}>核对推荐内容</Button>}>
      <div className="ros-recommendation-toolbar">
        <Tabs label="简历推荐分区" value={tab} onValueChange={setTab}><Tab value="compose" disabled={sending}>填写推荐</Tab><Tab value="history" disabled={sending}>推荐记录{history.length ? `（${history.length}）` : ''}</Tab></Tabs>
        {tab === 'history' && <Button size="small" icon={<RefreshCw size={14} />} disabled={loading || sending} onClick={reload}>刷新发送与回执</Button>}
      </div>
        {loadError && <p role="alert">{loadError} <Button onClick={reload}>重新加载</Button></p>}
        {error && <p role="alert" className="ros-recommendation-error">{error}</p>}
        {tab === 'compose' && (!review ? <form id={formId} onSubmit={event => {
          event.preventDefault(); setError('');
          if (!selected.length) { setError('请选择至少一位简历筛选人。'); return; }
          if (documents.length && !selectedDocumentIds.length) { setError('请选择至少一份简历附件。'); return; }
          if (selectedDocumentIds.length > 10) { setError('每次最多发送 10 份简历附件，请调整选择。'); return; }
          if (chosenDocuments.length !== selectedDocumentIds.length) { setError('所选简历附件已变更，请重新核对附件列表。'); return; }
          if (chosenDocuments.some(file => file.size <= 0 || file.size > 20 * 1024 * 1024)) { setError('请选择非空且不超过 20 MB 的简历附件。'); return; }
          if (RECOMMENDATION_FIELDS.some(({ key }) => !fields[key].trim())) { setError('请填写全部推荐意见；尚待核实的项目可注明“待核实”。'); return; }
          setFields(Object.fromEntries(RECOMMENDATION_FIELDS.map(({ key }) => [key, fields[key].trim()])) as RecommendationFields); setReview(true);
        }}>
          <div className="ros-recommendation-inputs">{RECOMMENDATION_FIELDS.map(({ key, label }) => <Field key={key} label={label} required><textarea rows={3} maxLength={500} disabled={locked} value={fields[key]} onChange={event => setFields(current => ({ ...current, [key]: event.target.value }))} /></Field>)}</div>
          <fieldset className="ros-recommendation-recipients ros-recommendation-documents" disabled={locked || loading || Boolean(loadError)}><legend>简历附件 <small>已选 {selectedDocumentIds.length} / 10</small></legend>
            {loading ? <CeramicSkeleton variant="line" lines={2} label="正在加载简历附件…" /> : documents.length ? <><div className="ros-recommendation-file-options">{documents.map(file => <Checkbox key={file.id} label={`${file.originalName}（${sizeOf(file.size)}）`} checked={selectedDocumentIds.includes(file.id)} onCheckedChange={checked => setSelectedDocumentIds(current => checked ? [...current, file.id] : current.filter(id => id !== file.id))} />)}</div><p className="ros-recommendation-note">最多 10 份，单份不超过 20 MB。</p></> : !loadError && <p className="ros-recommendation-note">当前没有可发送的简历附件，本次仅发送推荐意见。</p>}
          </fieldset>
          <fieldset className="ros-recommendation-recipients" disabled={locked || loading || !configured}><legend>简历筛选人 <small>已选 {selected.length} / 20</small></legend>
            {loading ? <CeramicSkeleton variant="line" lines={2} label="正在加载接收人…" /> : !configured ? <p>当前企业尚未配置飞书消息发送，请联系管理员完成配置。</p> : <>
              <div className="ros-recipient-selector-bar">
                <Button
                  type="button"
                  variant="secondary"
                  icon={<UsersRound size={16} />}
                  disabled={locked || !recipients.length}
                  onClick={() => setPickerOpen(true)}
                >
                  {selected.length ? `已选 ${selected.length} 位筛选人 · 修改` : '选择简历筛选人'}
                </Button>
                {selected.length > 0 && (
                  <Button type="button" variant="quiet" size="small" disabled={locked} onClick={() => setSelected([])}>清空</Button>
                )}
              </div>
              {chosen.length > 0 ? (
                <ul className="ros-recipient-selected-list" aria-label="已选简历筛选人">
                  {chosen.map(person => (
                    <li key={person.userId} className="ros-recipient-chip">
                      <span className="ros-recipient-chip__name">{nameOf(person)}</span>
                      <IconButton
                        size="small"
                        variant="quiet"
                        tooltip={false}
                        className="ros-recipient-chip__remove"
                        disabled={locked}
                        label={`移除 ${nameOf(person)}`}
                        onClick={() => setSelected(current => current.filter(id => id !== person.userId))}
                      >
                        <X size={13} aria-hidden="true" />
                      </IconButton>
                    </li>
                  ))}
                </ul>
              ) : !recipients.length ? (
                <p className="ros-recommendation-note">暂无可选的企业成员。</p>
              ) : null}
              {!directoryReady && <p className="ros-recommendation-note">企业通讯录待同步，当前仅显示已绑定的账号。</p>}
            </>}
          </fieldset>
        </form> : <section aria-label="发送前核对"><h3>核对推荐内容</h3><p>发送给：{chosen.map(nameOf).join('、')}</p><RecommendationContent fields={fields} /><section className="ros-recommendation-review-files" aria-label="待发送的简历附件"><h4>简历附件（{chosenDocuments.length}）</h4>{chosenDocuments.length ? <ul>{chosenDocuments.map(file => <li key={file.id}><FileText size={16} aria-hidden="true" /><span>{file.originalName}</span><small>{sizeOf(file.size)}</small></li>)}</ul> : <p>当前没有可发送的简历附件，本次仅发送推荐意见。</p>}</section></section>)}
        {tab === 'history' && <section aria-label="推荐记录" className="ros-recommendation-history">{submitted && <p role="status" className="ros-recommendation-submitted">推荐已发送。</p>}{!history.length && (loading ? <CeramicSkeleton variant="line" lines={2} label="正在加载记录…" /> : <p className="ros-recommendation-empty-note">暂无推荐记录。</p>)}{history.map(detail => <RecommendationDetailView
          key={detail.id}
          detail={detail}
          onSchedule={onSchedule && !disabled ? (time) => { setOpen(false); onSchedule(time); } : undefined}
          onUpdated={updated => setHistory(current => current.map(item => item.id === updated.id ? updated : item))}
          headerAction={<ButtonLink size="small" variant="quiet" href={recommendationHref(detail.id)} onClick={event => {
            if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
            event.preventDefault();
            event.currentTarget.focus();
            detailOverlay.open(detail.id);
          }}>查看推荐详情</ButtonLink>}
        />)}</section>}
    </ModalShell>
    <RecommendationRecipientPicker
      open={open && pickerOpen && !review && tab === 'compose'}
      onClose={() => setPickerOpen(false)}
      departments={departments}
      recipients={recipients}
      selectedIds={selected}
      onChangeSelected={setSelected}
      directoryReady={directoryReady}
    />
  </>;
}

export function RecommendationPageContent({ id, initialReply }: { id: string; initialReply?: RecommendationReplyDecision }) {
  return <main className="ros-recommendation-page">
    <header><h1>简历推荐</h1><a href="/recruitment">返回招聘工作台</a></header>
    <RecommendationRecord key={id} id={id} initialReply={initialReply}/>
  </main>;
}

export function RecommendationDetailDrawer() {
  const { value: id, close } = useOverlayQueryParam('recommendation');
  if (!id) return null;
  return <Drawer open size="wide" ariaLabel="简历推荐详情" className="ros-recommendation-drawer" onClose={close}>
    <OverlayHeader title="简历推荐详情" deepLinkHref={recommendationHref(id)} onClose={close}/>
    <OverlayBody><RecommendationRecord key={id} id={id}/></OverlayBody>
  </Drawer>;
}

function RecommendationRecord({ id, initialReply }: { id: string; initialReply?: RecommendationReplyDecision }) {
  const [detail, setDetail] = useState<RecommendationDetail>();
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    void request<RecommendationDetail>(`/api/recruitment/recommendations/${encodeURIComponent(id)}`, { signal: controller.signal }).then(setDetail).catch(cause => { if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : '暂时无法查看推荐。'); });
    return () => controller.abort();
  }, [id, attempt]);
  return error ? <div role="alert"><p>{error}</p><Button onClick={() => { setError(''); setDetail(undefined); setAttempt(value => value + 1); }}>重新加载</Button></div>
    : detail ? <RecommendationDetailView standalone detail={detail} initialReply={initialReply} onUpdated={setDetail}/>
    : <CeramicCardSkeleton label="正在加载推荐…" />;
}
