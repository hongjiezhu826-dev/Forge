"use client";

import { useRef, useState } from 'react';
import { ExternalLink, Link2, Pencil, Save, X } from 'lucide-react';
import { normalizeInterviewMeetingUrl } from '../../lib/recruitment/interviewMeeting';
import { useDialogs } from '../components/DialogProvider';
import { Button } from '../components/ui/Button';
import { Field } from '../components/ui/Field';
import type { RecruitmentInterview } from './recruitmentTypes';

export const INTERVIEW_MEETING_URL_ERROR = '请填写有效的 http:// 或 https:// 会议链接，勿包含账号密码。';

export function InterviewMeetingLink({ item, readOnly, busy, save }: {
  item: RecruitmentInterview;
  readOnly: boolean;
  busy: boolean;
  save: (input: { id: string; version?: number; meetingUrl: string }) => Promise<unknown>;
}) {
  const dialogs = useDialogs();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [draftVersion, setDraftVersion] = useState<number>();
  const [original, setOriginal] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const url = normalizeInterviewMeetingUrl(item.meetingUrl) || '';
  const editable = item.status === 'scheduled';
  const disabled = readOnly || busy || saving || !editable;
  const closeDisabled = busy || saving;
  const close = () => {
    setEditing(false);
    setError('');
    requestAnimationFrame(() => trigger.current?.focus());
  };
  const cancel = async () => {
    if (savingRef.current || closeDisabled) return;
    if (draft !== original && !(await dialogs.confirm({
      title: '放弃未保存的会议链接？', description: '本次修改将清除。', confirmLabel: '放弃修改',
    }))) return;
    close();
  };

  if (!editable && !url) return null;
  return <section className="ros-interview-meeting" aria-label="线上会议">
    <div className="ros-interview-meeting-summary">
      <span>线上会议</span>
      {url ? <a href={url} target="_blank" rel="noopener noreferrer"><ExternalLink size={16} aria-hidden="true" />打开会议</a> : <span className="ros-interview-meeting-empty">尚未填写会议链接</span>}
      {editable && !editing && <Button ref={trigger} disabled={disabled} icon={url ? <Pencil size={16} /> : <Link2 size={16} />} onClick={() => {
        setDraft(url); setOriginal(url); setDraftVersion(item.version); setError(''); setEditing(true);
      }}>{url ? '修改会议链接' : '补充会议链接'}</Button>}
    </div>
    {editing && <form className="ros-interview-meeting-form" onSubmit={async event => {
      event.preventDefault();
      if (disabled || savingRef.current) return;
      const meetingUrl = normalizeInterviewMeetingUrl(draft);
      if (meetingUrl === null) { setError(INTERVIEW_MEETING_URL_ERROR); return; }
      savingRef.current = true; setSaving(true); setError('');
      try {
        if (await save({ id: item.id, version: draftVersion, meetingUrl })) close();
      } finally { savingRef.current = false; setSaving(false); }
    }}>
      <Field label="线上会议链接" error={error}>
        <input autoFocus type="url" inputMode="url" name="meetingUrl" maxLength={2048} placeholder="https://" disabled={disabled} value={draft} onChange={event => { setDraft(event.target.value); setError(''); }} />
      </Field>
      <div className="ros-interview-meeting-actions">
        <Button icon={<Save size={16} />} type="submit" disabled={disabled}>保存会议链接</Button>
        <Button icon={<X size={16} />} type="button" disabled={closeDisabled} onClick={() => void cancel()}>取消修改</Button>
      </div>
    </form>}
  </section>;
}
