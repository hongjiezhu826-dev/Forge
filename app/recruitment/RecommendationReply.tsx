"use client";

import { useId, useRef, useState } from 'react';
import { CalendarDays, Check, X } from 'lucide-react';
import { m } from 'motion/react';
import { tenantFetch } from '../../lib/client/tenantFetch';
import type { RecommendationDelivery, RecommendationDetail, RecommendationReplyDecision } from '../../lib/recruitment/recommendationTypes';
import { FORGE_SPRINGS } from '../design-system/motionPresets';
import { Button } from '../components/ui/Button';
import { Field } from '../components/ui/Field';
import { useSiteMotion } from '../components/ui/Motion';

export type { RecommendationReplyDecision } from '../../lib/recruitment/recommendationTypes';
type ReplyRequest = { decision: RecommendationReplyDecision; availableTime?: string; reason?: string };

class ReplyApiError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

async function requestDetail(path: string, init?: RequestInit): Promise<RecommendationDetail> {
  const response = await tenantFetch(path, init);
  const body = await response.json() as { ok?: boolean; error?: string; data?: RecommendationDetail };
  if (!response.ok || !body.ok || !body.data) throw new ReplyApiError(body.error || '暂时无法保存回执，请重试。', response.status);
  return body.data;
}

export function RecommendationReply({ recommendationId, recipient, initialDecision, onUpdated }: {
  recommendationId: string;
  recipient: RecommendationDelivery;
  initialDecision?: RecommendationReplyDecision;
  onUpdated?: (detail: RecommendationDetail) => void;
}) {
  const formId = useId();
  const { reducedMotion } = useSiteMotion();
  const [decision, setDecision] = useState<RecommendationReplyDecision | undefined>(initialDecision);
  const [availableTime, setAvailableTime] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [refreshNeeded, setRefreshNeeded] = useState(false);
  const [savedRecipient, setSavedRecipient] = useState<RecommendationDelivery>();
  const savingRef = useRef(false);
  const pendingRequest = useRef<ReplyRequest | undefined>(undefined);
  const current = savedRecipient ?? recipient;
  const reply = current.reply;
  const replied = reply && reply.decision !== 'pending';
  const canReply = current.canReply === true && !replied;
  const locked = saving || uncertain || refreshNeeded;
  const detailPath = `/api/recruitment/recommendations/${encodeURIComponent(recommendationId)}`;

  const accept = (updated: RecommendationDetail) => {
    const person = updated.recipients.find(item => item.userId === recipient.userId);
    if (!person) throw new Error('回执状态暂时无法核实，请重试。');
    setSavedRecipient(person);
    setUncertain(false);
    setRefreshNeeded(false);
    setError('');
    pendingRequest.current = undefined;
    onUpdated?.(updated);
  };
  const refresh = async () => {
    if (savingRef.current) return;
    savingRef.current = true; setSaving(true);
    try { accept(await requestDetail(detailPath)); }
    catch { setError('暂时无法读取最新回执，请重试。'); }
    finally { savingRef.current = false; setSaving(false); }
  };
  const submit = async () => {
    if (!canReply || savingRef.current || refreshNeeded || !decision) return;
    const payload = pendingRequest.current ?? (decision === 'arrange_interview'
      ? { decision, availableTime: availableTime.trim() }
      : { decision, reason: reason.trim() });
    if (payload.decision === 'arrange_interview' && !payload.availableTime) { setError('请填写方便面试的时间。'); return; }
    if ((payload.availableTime?.length ?? 0) > 500 || (payload.reason?.length ?? 0) > 500) { setError('回执内容最多 500 字，请精简后提交。'); return; }
    pendingRequest.current = payload;
    savingRef.current = true; setSaving(true); setError('');
    try {
      accept(await requestDetail(`${detailPath}/reply`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) }));
    } catch (cause) {
      if (cause instanceof ReplyApiError && cause.status === 409) {
        setRefreshNeeded(true);
        try { accept(await requestDetail(detailPath)); }
        catch { setError('回执状态已变化，暂时无法读取最新结果。请刷新回执。'); }
      } else {
        const unknown = uncertain || !(cause instanceof ReplyApiError) || cause.status >= 500;
        setUncertain(unknown);
        if (!unknown) pendingRequest.current = undefined;
        setError(unknown ? '暂未确认回执是否保存，请核实本次回执。重试会保留同一内容。' : cause.message);
      }
    } finally { savingRef.current = false; setSaving(false); }
  };

  if (replied) return <m.section
    className="ros-recommendation-reply ros-recommendation-reply--settled"
    data-decision={reply.decision}
    aria-label={`${recipient.displayName || recipient.username}的筛选回执`}
    initial={reducedMotion ? false : { opacity: 0, x: reply.decision === 'arrange_interview' ? 18 : -18, rotate: reply.decision === 'arrange_interview' ? 1.2 : -1.2 }}
    animate={{ opacity: 1, x: 0, rotate: 0 }}
    transition={FORGE_SPRINGS.vivid}
  >
    <span className="ros-recommendation-reply-result" data-decision={reply.decision}><Check size={16} aria-hidden="true" />{reply.decision === 'arrange_interview' ? '安排面试' : '简历不通过'}</span>
    <dl className="ros-recommendation-reply-details"><dt>{reply.decision === 'arrange_interview' ? '方便时间' : '理由'}</dt><dd>{reply.decision === 'arrange_interview' ? reply.availableTime : reply.reason || '未填写理由'}</dd></dl>
    {reply.repliedAt && <p className="ros-recommendation-reply-time">回执于 {new Date(reply.repliedAt).toLocaleString('zh-CN', { hour12: false })}</p>}
  </m.section>;

  const tiltMotion = reducedMotion
    ? undefined
    : decision === 'arrange_interview'
      ? { rotate: 0.7, x: 4 }
      : decision === 'not_suitable'
        ? { rotate: -0.7, x: -4 }
        : { rotate: 0, x: 0 };

  return <m.section
    className="ros-recommendation-reply"
    data-intent={decision ?? 'idle'}
    aria-label={`${recipient.displayName || recipient.username}的筛选回执`}
    animate={tiltMotion}
    transition={FORGE_SPRINGS.vivid}
  >
    <span className="ros-recommendation-reply-pending">待回执</span>
    {canReply && <>
      <div className="ros-recommendation-reply-options">
        <Button icon={<CalendarDays size={16} />} aria-pressed={decision === 'arrange_interview'} aria-controls={decision === 'arrange_interview' ? formId : undefined} disabled={locked} onClick={() => { setDecision('arrange_interview'); setError(''); }}>安排面试</Button>
        <Button icon={<X size={16} />} aria-pressed={decision === 'not_suitable'} aria-controls={decision === 'not_suitable' ? formId : undefined} disabled={locked} onClick={() => { setDecision('not_suitable'); setError(''); }}>简历不通过</Button>
      </div>
      {decision && <form id={formId} className="ros-recommendation-reply-form" aria-label="提交筛选回执" noValidate onSubmit={event => { event.preventDefault(); void submit(); }}>
        {decision === 'arrange_interview'
          ? <Field label="方便时间" required><textarea rows={3} maxLength={500} placeholder="例如：下周二、周三 14:00 后" value={availableTime} disabled={locked} onChange={event => { setAvailableTime(event.target.value); setError(''); }} /></Field>
          : <Field label="理由（选填）"><textarea rows={3} maxLength={500} value={reason} disabled={locked} onChange={event => { setReason(event.target.value); setError(''); }} /></Field>}
        {decision === 'not_suitable' && <p className="ros-recommendation-note">提交「简历不通过」后，仍处于简历筛选阶段的候选人将自动进入淘汰库。</p>}
        {error && <p role="alert" className="ros-recommendation-error">{error}</p>}
        <div className="ros-recommendation-reply-actions">
          {refreshNeeded ? <Button disabled={saving} onClick={() => void refresh()}>{saving ? '正在刷新…' : '刷新回执'}</Button> : <Button type="submit" icon={<Check size={16} />} disabled={saving}>{saving ? '正在提交…' : uncertain ? '核实本次回执' : '提交回执'}</Button>}
          <Button variant="quiet" disabled={locked} onClick={() => { setDecision(undefined); setError(''); }}>取消</Button>
        </div>
      </form>}
    </>}
  </m.section>;
}
