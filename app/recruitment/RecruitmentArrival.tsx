"use client";

import { DateInput } from "../components/ui/DateInput";
import { useId, useState } from 'react';
import type { OrganizationDirectory } from '../../db/organizationDirectory';
import { Button, ButtonLink } from '../components/ui/Button';
import { ChoiceSelect } from '../components/ui/ChoiceSelect';
import { Drawer, OverlayBody, OverlayFooter, OverlayHeader } from '../components/ui/Dialog';
import { Checkbox } from '../components/ui/SelectionControls';
import { Field } from '../components/ui/Field';
import { SectionHeader } from '../components/ui/SectionHeader';
import type { RecruitmentApplication } from './recruitmentTypes';

export type RecruitmentHandoff = { employeeId: string | null; probation?: { caseId: string } | { create: true; employeeId?: string } | null };
export function ProbationHandoffLink({ handoff, caseLabel }: { handoff?: RecruitmentHandoff; caseLabel: string }) {
  const target = handoff?.probation;
  if (!target) return null;
  if ("caseId" in target) return <ButtonLink href={"/probation/" + encodeURIComponent(target.caseId)}>{caseLabel}</ButtonLink>;
  const employeeId = target.employeeId ?? handoff.employeeId;
  return employeeId ? <ButtonLink href={"/probation?" + new URLSearchParams({ view: "hr", employeeId })}>建立试用档案</ButtonLink> : null;
}

export function ArrivalReceipt({person,handoff,onClose}:{person:string;handoff?:RecruitmentHandoff;onClose:()=>void}) {
  return <section className="ros-handoff" aria-label="实际到岗回执"><SectionHeader title={person+'已实际到岗'} actions={<Button onClick={onClose}>关闭回执</Button>}/>
    <p>已交接。</p>{(handoff?.employeeId || handoff?.probation) && <div className="ros-title-actions">
      {handoff.employeeId && <ButtonLink href={'/admin/employees?employeeId='+encodeURIComponent(handoff.employeeId)}>查看员工档案</ButtonLink>}
      <ProbationHandoffLink handoff={handoff} caseLabel="查看试用个案" />
    </div>}</section>;
}

type Props = {
  application:RecruitmentApplication; person:string; position:string; department:string; center:string; directory:OrganizationDirectory;
  hireReview:''|'incomplete'|'revoked'; canOverride:boolean; offline?:boolean; busy:boolean; error:string; reviewRoster?:boolean; resetRoster?:()=>void; save:(action:string,input:Record<string,unknown>,success:string)=>Promise<unknown>; onClose:()=>void;
};
export function RecruitmentArrival({application,hireReview,canOverride,offline,person,position,department,center,directory,busy,error,reviewRoster,resetRoster,save,onClose}:Props) {
  const formId = useId();
  const [today] = useState(() => new Date(Date.now()+8*3_600_000).toISOString().slice(0,10));
  const [date,setDate] = useState(offline ? '' : today);
  const [evidence,setEvidence] = useState('');
  const [acknowledged,setAcknowledged] = useState(false);
  const [overrideReason,setOverrideReason] = useState('');
  const [idempotencyKey] = useState(()=>crypto.randomUUID());
  const [rosterChoice,setRosterChoice] = useState("existing");
  const [employeeNo,setEmployeeNo] = useState("");
  function clearIdentity() { if (reviewRoster) {setEmployeeNo("");setRosterChoice("existing");resetRoster?.();} }
  const centers = new Map(directory.centers.map(item=>[item.id,item.label]));
  const departments = directory.departments.filter(d=>d.status==='active');
  const matches = departments.filter(d=>d.label===department && (!center || centers.get(d.centerId)===center));
  const [departmentId,setDepartmentId] = useState(matches.length===1 ? matches[0].id : '');
  const availablePositions = directory.positions.filter(p=>p.status==='active' && p.departmentId===departmentId);
  const matchesPosition = availablePositions.filter(p=>p.label===position);
  const [positionId,setPositionId] = useState(matchesPosition.length===1 ? matchesPosition[0].id : '');
  const ready = Boolean((hireReview!=='incomplete' || acknowledged) && (hireReview!=='revoked' || (canOverride && overrideReason.trim())) && date && date <= today && (!offline || evidence.trim()) && (!departments.length || departmentId) && (!availablePositions.length || positionId)
    && (!reviewRoster || rosterChoice === "different" || employeeNo.trim()));
  return <Drawer open motion="smooth" size="md" ariaLabel="确认实际到岗" closeOnEscape={!busy} closeOnBackdrop={false} onClose={onClose}>
    <OverlayHeader title="确认实际到岗" description={person + " · " + position} onClose={onClose} closeDisabled={busy}/>
    <OverlayBody><form id={formId} className="ros-feedback-form" onSubmit={async e=>{
      e.preventDefault(); if (busy || !ready) return;
      const result = await save('transition_application',{id:application.id,toStage:'hired',version:application.version,hireDate:date,idempotencyKey,
        ...(hireReview==='incomplete' && {acknowledgeIncompleteBgCheck:acknowledged}),
        ...(hireReview==='revoked' && {bgCheckOverrideReason:overrideReason.trim()}),
        ...(offline ? {recordSource:'offline',occurredOn:date,evidence:evidence.trim()} : {reason:'经办人确认实际到岗',evidence:'实际到岗日期 '+date}),
        ...(departmentId && {organizationDepartmentId:departmentId}),...(positionId && {organizationPositionId:positionId}),
        ...(reviewRoster && (rosterChoice === "different" ? { distinctRosterPerson:true } : { confirmedRosterEmployeeNo:employeeNo.trim() }))},'实际到岗已记录。');
      if (result) onClose();
    }}>
      <Field label="实际到岗日期" required><DateInput type="date" max={today} value={date} disabled={busy} onValueChange={dateValue => {setDate(dateValue);clearIdentity();}}/></Field>
      {offline && <Field label="记录依据" required><textarea value={evidence} maxLength={6000} disabled={busy} placeholder="填写到岗签到、入职登记表等凭据" onChange={e=>setEvidence(e.target.value)}/></Field>}
      {departments.length>0 && <Field label="入职部门" required><ChoiceSelect aria-label="入职部门" value={departmentId} disabled={busy} placeholder="请选择实际入职部门"
        options={[{ value: '', label: '请选择实际入职部门' }, ...departments.map(d => ({ value: d.id, label: [centers.get(d.centerId), d.label].filter(Boolean).join(' · ') }))]}
        onValueChange={id => { setDepartmentId(id); clearIdentity(); const options = directory.positions.filter(p => p.status === 'active' && p.departmentId === id && p.label === position); setPositionId(options.length === 1 ? options[0].id : ''); }} /></Field>}
      {availablePositions.length>0 && <Field label="入职岗位" required><ChoiceSelect aria-label="入职岗位" value={positionId} disabled={busy} placeholder="请选择实际入职岗位"
        options={[{ value: '', label: '请选择实际入职岗位' }, ...availablePositions.map(p => ({ value: p.id, label: p.label }))]}
        onValueChange={setPositionId} /></Field>}
      {error && <p role="alert">{error}</p>}
      {hireReview==='incomplete' && <Checkbox label="我已知悉背调尚未完成，确认办理入职" checked={acknowledged} disabled={busy} onCheckedChange={setAcknowledged}/>}
      {hireReview==='revoked' && canOverride && <Field label="背调撤回后的入职特批理由" required><textarea maxLength={2000} value={overrideReason} onChange={e=>setOverrideReason(e.target.value)} disabled={busy}/></Field>}
      {reviewRoster && <>
        <Field label="核对花名册身份"><ChoiceSelect aria-label="核对花名册身份" value={rosterChoice} disabled={busy}
          options={[{ value: 'existing', label: '沿用花名册中的员工档案' }, { value: 'different', label: '已核对，本次到岗的是另一人' }]}
          onValueChange={setRosterChoice} /></Field>
        {rosterChoice === "existing" && <Field label="花名册正式工号" required><input value={employeeNo} maxLength={80} disabled={busy} onChange={e=>setEmployeeNo(e.target.value)} /></Field>}
      </>}
    </form></OverlayBody>
    <OverlayFooter secondary={<Button disabled={busy} onClick={onClose}>取消</Button>}
      primary={<Button type="submit" form={formId} variant="primary" disabled={!ready} loading={busy}>确认已实际到岗</Button>}/>
  </Drawer>;
}
