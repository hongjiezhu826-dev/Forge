"use client";
import { DateInput } from "../components/ui/DateInput";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Button } from '../components/ui/Button';
import { ChoiceSelect } from '../components/ui/ChoiceSelect';
import { DialogPresence, ModalShell } from '../components/ui/Dialog';
import { Field } from '../components/ui/Field';
import { Checkbox } from '../components/ui/SelectionControls';
import { InlineNotice } from '../components/ui/InlineNotice';
import { fetchForgeJson } from '../ai/forgeApiClient';
import type { ProjectHub } from './projectHubTypes';
import type { DocumentSnapshot, MeetingExtraction } from '../../lib/feishu/meetingContracts';
import type { ConfirmMeetingActionsInput, MeetingActionsResult } from '../../db/projectMeetingActions';
type Edit = ConfirmMeetingActionsInput['items'][number] & { selected: boolean };
async function api<T>(path: string, body?: unknown, signal?: AbortSignal) {
  const { response, data } = await fetchForgeJson<T & { error?: { message?: string }; message?: string }>(path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal } : { signal });
  if (!response.ok) throw new Error(response.status === 409 ? '内容或权限已发生变化。当前编辑已保留，请重新导入并核对。' : data.error?.message ?? data.message ?? '请求未完成，请检查权限后重试。');
  return data;
}
export function MeetingActionsImport({ project, meeting, members, disabled, onApplied, readOnly = false }: { project: ProjectHub; meeting: { id: string; revision: number }; members: Array<{ username: string; displayName: string }>; disabled: boolean; onApplied?: () => Promise<void> | void; readOnly?: boolean }) {
  const [open, setOpen] = useState(false), [available, setAvailable] = useState(false), [connected, setConnected] = useState(false);
  const [url, setUrl] = useState(''), [source, setSource] = useState<DocumentSnapshot | null>(null), [run, setRun] = useState<MeetingExtraction | null>(null);
  const [edits, setEdits] = useState<Edit[]>([]), [busy, setBusy] = useState(false), [error, setError] = useState(''), [notice, setNotice] = useState('');
  const [revoking, setRevoking] = useState(false), [revokeError, setRevokeError] = useState('');
  const revokeTrigger = useRef<HTMLButtonElement>(null), cancelRevoke = useRef<HTMLButtonElement>(null);
  const [history, setHistory] = useState<Array<{ id: string; status: string; createdAt: string }>>([]);
  const [appliedVersion, setAppliedVersion] = useState(project.version);
  const requestKey = useRef(''), confirmPayload = useRef<ConfirmMeetingActionsInput | null>(null), appliedRun = useRef(''), controller = useRef<AbortController | null>(null);
  const endpoint = `/api/project-hubs/meeting-actions?projectId=${encodeURIComponent(project.id)}`;
  const documents = `/api/integrations/feishu/documents?projectId=${encodeURIComponent(project.id)}`;
  const refreshGrant = useCallback(async () => { const value = await api<{ available: boolean; connected: boolean }>(documents); setAvailable(value.available); setConnected(value.connected); }, [documents]);
  useEffect(() => { let active = true; void api<{ available: boolean; connected: boolean }>(documents).then(value => { if (active) { setAvailable(value.available); setConnected(value.connected); } }).catch(() => {}); return () => { active = false; controller.current?.abort(); }; }, [documents]);
  const load = useCallback(async (id: string, signal?: AbortSignal) => {
    const value = await api<MeetingExtraction>(`${endpoint}&extractionId=${encodeURIComponent(id)}`, undefined, signal); setRun(value);
    if (value.drafts.length > 0 && appliedRun.current !== value.id) {
      appliedRun.current = value.id; confirmPayload.current = null;
      setEdits(value.drafts.map(draft => ({ draftId: draft.id, title: draft.title, detail: draft.detail, assignedTo: '', milestoneId: '', dueDate: draft.dueDate ?? '', selected: false })));
    }
    const snapshot = await api<{ snapshot: DocumentSnapshot }>(`${endpoint}&sourceId=${encodeURIComponent(value.sourceId)}`, undefined, signal); setSource(snapshot.snapshot);
  }, [endpoint]);
  const runId = run?.id, runStatus = run?.status;
  useEffect(() => {
    if (!open || !runId || !['queued', 'running'].includes(runStatus ?? '')) return;
    const abort = new AbortController();
    const timer = setInterval(() => { void load(runId, abort.signal).catch(e => { if (!abort.signal.aborted) setError(e.message); }); }, 5000);
    return () => { abort.abort(); clearInterval(timer); };
  }, [open, runId, runStatus, load]);
  useLayoutEffect(() => {
    if (revoking) cancelRevoke.current?.focus();
    else if (revokeTrigger.current) { revokeTrigger.current.focus(); revokeTrigger.current = null; }
  }, [revoking]);
  const perform = async (operation: () => Promise<void>) => { if (busy) return; setBusy(true); setError(''); setNotice(''); try { await operation(); } catch (e) { setError(e instanceof Error ? e.message : '请求未完成。'); } finally { setBusy(false); } };
  const show = async () => { setOpen(true); await perform(async () => {
    await refreshGrant();
    const result = await api<{ history: typeof history }>(`${endpoint}&meetingId=${encodeURIComponent(meeting.id)}`); setHistory(result.history);
    const requested = new URLSearchParams(window.location.search).get('meetingExtraction');
    if (!run && result.history.length) await load(result.history.find(item => item.id === requested)?.id ?? result.history[0].id);
  }); };
  const patch = (id: string, value: Partial<Edit>) => { confirmPayload.current = null; setEdits(rows => rows.map(row => row.draftId === id ? { ...row, ...value } : row)); };
  const extract = async () => perform(async () => {
    controller.current?.abort(); controller.current = new AbortController();
    const imported = await api<{ sourceId: string }>(endpoint, { action: 'import', projectId: project.id, meetingId: meeting.id, meetingRevision: meeting.revision, url, requestKey: crypto.randomUUID() }, controller.current.signal);
    const next = await api<MeetingExtraction>(endpoint, { action: 'extract', projectId: project.id, meetingId: meeting.id, sourceId: imported.sourceId, requestKey: crypto.randomUUID() }, controller.current.signal);
    setRun(next); await load(next.id); setNotice(next.status === 'ready' ? '已载入本来源的提取记录。' : '正在提取，离开此窗口后仍会继续。');
  });
  const confirm = async () => perform(async () => {
    if (!run || !source) return;
    requestKey.current = confirmPayload.current?.requestKey ?? crypto.randomUUID();
    const payload = confirmPayload.current ?? { projectId: project.id, projectVersion: Math.max(project.version, appliedVersion), meetingId: meeting.id, meetingRevision: meeting.revision,
      extractionId: run.id, extractionRevision: run.revision, requestKey: requestKey.current, items: edits.filter(row => row.selected).map(row => ({ draftId: row.draftId, title: row.title, detail: row.detail, assignedTo: row.assignedTo, milestoneId: row.milestoneId, dueDate: row.dueDate, ...(row.existingTaskId ? { existingTaskId: row.existingTaskId } : {}) })) };
    confirmPayload.current = payload;
    const result = await api<MeetingActionsResult>(endpoint, { action: 'confirm', ...payload });
    setAppliedVersion(result.projectVersion); confirmPayload.current = null;
    setNotice(`已确认 ${result.links.length} 项。任务已进入项目与个人待办。`); setEdits(rows => rows.map(row => ({ ...row, selected: false })));
    setRun({ ...run, drafts: run.drafts.map(draft => { const link = result.links.find(link => link.draftId === draft.id); return link ? { ...draft, confirmedTaskId: link.taskId, confirmedAt: new Date().toISOString() } : draft; }) });
    await onApplied?.();
  });
  const selected = edits.filter(row => row.selected && !run?.drafts.find(draft => draft.id === row.draftId)?.confirmedTaskId), valid = selected.length > 0 && selected.every(row => row.title.trim() && row.assignedTo && row.milestoneId && row.dueDate);
  async function revokeGrant() {
    if (!revoking || busy || readOnly || !connected) return;
    setBusy(true); setRevokeError('');
    try {
      const { response, data } = await fetchForgeJson<{ error?: string }>(documents, { method: 'DELETE' });
      if (!response.ok) throw new Error(data.error || '撤回未完成。');
      setRevoking(false);
      setConnected(false); setRun(null); setSource(null); setEdits([]); setNotice('文档授权已撤回。');
      setError('');
    } catch (e) {
      setRevokeError(e instanceof Error ? e.message : '撤回未完成。');
    } finally {
      setBusy(false);
    }
  }
  const close = revoking ? () => setRevoking(false) : () => setOpen(false);
  const canConfirm = run?.status === "ready" && !readOnly;
  return <>
    <Button variant="secondary" disabled={disabled} onClick={() => void show()}>纪要行动项</Button>
    <DialogPresence>{open && <ModalShell open onClose={close} title={revoking ? "撤回飞书文档授权？" : "纪要行动项"}
      ariaLabel={revoking ? undefined : "纪要行动项核对"}
      size={revoking ? "sm" : "lg"} className="project-review-meeting-dialog" busy={busy}
      secondary={<Button ref={revoking ? cancelRevoke : undefined} disabled={busy} onClick={close}>{revoking || canConfirm ? '取消' : '关闭窗口'}</Button>}
      primary={revoking ? <Button variant="danger" loading={busy} onClick={() => void revokeGrant()}>撤回授权</Button>
        : canConfirm && <Button variant="primary" loading={busy} disabled={disabled || !available || !valid} onClick={() => void confirm()}>确认选中的 {selected.length} 项</Button>}>
      {revoking && <><p>撤回后需重新授权才能导入飞书纪要。</p>{revokeError && <InlineNotice tone="error">{revokeError}</InlineNotice>}</>}
      <div className="project-meeting-actions-content" hidden={revoking}>
      {error && <InlineNotice tone="error">{error}</InlineNotice>}{notice && <InlineNotice tone="info">{notice}</InlineNotice>}
      {!available && <p>当前暂停导入与确认；已有记录仍需通过身份和文档权限核验。</p>}
      {available && !readOnly && <>
        <div className="project-review-meeting__actions">
          {!connected && <Button disabled={busy} onClick={() => void perform(async () => { const result = await api<{ authorizeUrl: string }>(documents, {}); window.open(result.authorizeUrl, '_blank', 'noopener,noreferrer'); })}>授权只读文档</Button>}
          <Button variant="secondary" disabled={busy} onClick={() => void perform(refreshGrant)}>刷新授权状态</Button>
          {connected && <Button variant="danger" disabled={busy} onClick={event => { revokeTrigger.current = event.currentTarget; setRevokeError(''); setRevoking(true); }}>撤回文档授权</Button>}
        </div>
        <Field label="飞书纪要链接" helper="仅支持已配置企业的 docx 与 wiki 文档。"><input type="url" value={url} disabled={busy || !connected} onChange={e => setUrl(e.target.value)} /></Field>
        <Button variant={run?.status === 'ready' ? "secondary" : "primary"} disabled={busy || !connected || !url || ['queued', 'running'].includes(run?.status ?? '')} onClick={() => void extract()}>导入并提取行动项</Button>
      </>}
      {history.length > 0 && <Field label="提取记录"><ChoiceSelect aria-label="提取记录" disabled={busy} placeholder="请选择" value={run?.id ?? ''} onValueChange={next => { if (next) void perform(() => load(next)); }} options={history.map(item => ({ value: item.id, label: `${item.createdAt.slice(0, 16).replace('T', ' ')} · ${({ ready: '待核对', queued: '等待提取', running: '提取中', failed: '未完成', canceled: '已取消', superseded: '已更新' } as Record<string, string>)[item.status]}` }))} /></Field>}
      {run && ['queued', 'running'].includes(run.status) && <Button variant="danger" disabled={busy} onClick={() => void perform(async () => { setRun(await api<MeetingExtraction>(endpoint, { action: 'cancel', projectId: project.id, extractionId: run.id })); setNotice('已取消本次提取。'); })}>取消提取</Button>}
      {source && <p><a href={source.sourceUrl} target="_blank" rel="noreferrer">{source.title || '打开原纪要'}</a>{source.importedAt ? ` · 导入于 ${source.importedAt.slice(0,16).replace('T',' ')}` : ''}</p>}
      {source && available && !readOnly && run && !['queued','running'].includes(run.status) && <Button variant="secondary" disabled={busy} onClick={() => void perform(async () => { const next = await api<MeetingExtraction>(endpoint, { action: 'extract', projectId: project.id, meetingId: meeting.id, sourceId: source.id, requestKey: crypto.randomUUID(), reextract: true }); setRun(next); setEdits([]); setNotice('已重新提取。'); })}>重新提取</Button>}
      {run?.status === 'ready' && !run.drafts.length && <p>未提取到可核对的行动项。</p>}
      {run?.drafts.map((draft, index) => { const edit = edits.find(row => row.draftId === draft.id); if (!edit) return null; return <fieldset className="project-review-meeting-attendees project-review-meeting-form" key={draft.id} disabled={busy || !available || readOnly || run.status !== 'ready' || !!draft.confirmedTaskId}>
        <legend>行动项 {index + 1}</legend><Checkbox label="选择此项" checked={edit.selected} onCheckedChange={checked => patch(draft.id, { selected: checked })} />
        {draft.confirmedTaskId && <p>已确认：<a href={`/projects?id=${encodeURIComponent(project.id)}&actionId=${encodeURIComponent(draft.confirmedTaskId)}`}>查看项目任务</a></p>}
        {!!draft.priorTaskIds?.length && !draft.confirmedTaskId && <p>同一原文已有 {draft.priorTaskIds.length} 项任务，请核对是否关联：{draft.priorTaskIds.map(id => <a key={id} href={`/projects?id=${encodeURIComponent(project.id)}&actionId=${encodeURIComponent(id)}`}>查看已有任务 </a>)}</p>}
        <p>原文：<q>{draft.anchors.map(anchor => anchor.quote).join(' / ')}</q></p>
        <p>原文负责人：{draft.ownerText || '未明确'}；原文时间：{draft.dueText || '未明确'}</p>
        <Field label="任务标题"><input value={edit.title} maxLength={180} onChange={e => patch(draft.id, { title: e.target.value })} /></Field>
        <Field label="交付内容"><textarea value={edit.detail} maxLength={2000} onChange={e => patch(draft.id, { detail: e.target.value })} /></Field>
        <Field label="负责人"><ChoiceSelect aria-label="负责人" placeholder="请核对账号" value={edit.assignedTo} onValueChange={next => patch(draft.id, { assignedTo: next })} options={[{ value: '', label: '请核对账号' }, ...members.map(member => ({ value: member.username, label: member.displayName || member.username }))]} /></Field>
        <Field label="里程碑"><ChoiceSelect aria-label="里程碑" placeholder="请选择" value={edit.milestoneId} onValueChange={next => patch(draft.id, { milestoneId: next })} options={[{ value: '', label: '请选择' }, ...project.milestones.map(m => ({ value: m.id, label: m.title }))]} /></Field>
        <Field label="截止日期"><DateInput type="date" value={edit.dueDate} onValueChange={dateValue => patch(draft.id, { dueDate: dateValue })} /></Field>
        <Field label="关联已有任务"><ChoiceSelect aria-label="关联已有任务" placeholder="创建新任务" value={edit.existingTaskId ?? ''} onValueChange={next => patch(draft.id, { existingTaskId: next || undefined })} options={[{ value: '', label: '创建新任务' }, ...project.actions.filter(action => action.itemType === 'task' && action.sourceType === 'project').map(action => ({ value: action.id, label: action.task }))]} /></Field>
      </fieldset>; })}
      </div>
    </ModalShell>}</DialogPresence>
  </>;
}
