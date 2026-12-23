import { DEFAULT_FEISHU_OFFER_WIDGETS, type FeishuOfferWidgetMap } from '../../db/core/integrationMappings';
import { getRuntimeEnv } from '../../app/runtimeEnv';
import { approvalControlValues } from '../recruitmentOffer/preparation';
import type { FieldKey, TemplateKind } from '../recruitmentOffer/contract';
import type { ApprovedOfferSource } from './feishuOfferApprovals';
import { feishuConfig, tenantToken } from './feishuClient';

export type ApprovedFinalFile = {fieldId:string; reference:string};
type DefinitionField = {id?:unknown;name?:unknown;type?:unknown;value?:unknown};

/** Resolve only configured, approved controls; arbitrary payload strings never set the binding. */
export function approvedRecordId(definition:DefinitionField[], form:DefinitionField[], configured:string|undefined, label:string): string|null|undefined {
  const matches=definition.filter(f=>configured ? f.id===configured : f.name===label);
  if (!matches.length) return undefined;
  if (matches.length!==1 || matches[0].type!=='input') return null;
  const recorded=form.find(f=>f.id===matches[0].id);
  if (!recorded || recorded.value==='' || recorded.value===null) return undefined;
  return (recorded.type===undefined || recorded.type==='input') && typeof recorded.value==='string' && /^[A-Za-z0-9_-]{1,128}$/.test(recorded.value) ? recorded.value : null;
}
export function approvedFinalFile(definition:DefinitionField[], form:DefinitionField[], configuredId?:string): ApprovedFinalFile | undefined {
  const fields = definition.filter(f => (configuredId ? f.id === configuredId : f.name === '最终录用通知书')
    && (f.type === 'attachment' || f.type === 'attachmentV2'));
  if (fields.length !== 1 || typeof fields[0].id !== 'string') return;
  const field = fields[0];
  const entry = form.find(f => f.id === field.id);
  if (!entry || entry.type !== undefined && entry.type !== field.type || !Array.isArray(entry.value) || entry.value.length !== 1) return;
  const file = entry.value[0];
  const reference = typeof file === 'string' ? file : file && typeof file === 'object' ? file.file_token || file.url || file.download_url : '';
  if (typeof reference !== 'string' || !reference.trim()) return;
  return {fieldId:fields[0].id,reference:reference.trim()};
}

/** Only the one attachment in the approved final-file control can supply this digest. */
export async function approvedFileHash(file:ApprovedFinalFile, expectedBytes:number):Promise<string|null> {
  const config = feishuConfig();
  if (!config || expectedBytes <= 0 || expectedBytes > 8 * 1024 * 1024) return null;
  let target: URL, headers: HeadersInit | undefined;
  if (/^[A-Za-z0-9_-]{8,128}$/.test(file.reference)) {
    target = new URL('https://open.feishu.cn/open-apis/drive/v1/medias/' + encodeURIComponent(file.reference) + '/download');
    headers = {Authorization:'Bearer ' + await tenantToken(config)};
  } else {
    try { target = new URL(file.reference); } catch { return null; }
    if (target.protocol !== 'https:' || target.username || target.password || target.port || target.hash
      || !(target.hostname === 'open.feishu.cn' || target.hostname.endsWith('.feishucdn.com') || target.hostname.endsWith('.feishu.cn'))) return null;
  }
  const response = await fetch(target,{headers,credentials:'omit',redirect:'error',signal:AbortSignal.timeout(12000)});
  if (!response.ok || !response.body) return null;
  const reader = response.body.getReader(), bytes = new Uint8Array(expectedBytes);
  let size = 0;
  for (;;) {
    const {value,done} = await reader.read();
    if (done) break;
    if (size + value.length > expectedBytes) {await reader.cancel();return null;}
    bytes.set(value,size);size += value.length;
  }
  if (size !== expectedBytes) return null;
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(b => b.toString(16).padStart(2,'0')).join('');
}

export const offerApprovalField = (key:'FINAL_ATTACHMENT'|'CANDIDATE_ID'|'POSITION_ID') => getRuntimeEnv('FEISHU_OFFER_'+key+'_FIELD_ID')?.trim();
export type OfferApprovalProof = {fieldId:string;sourceHash:string;instanceCode:string;approvalCode:string;approvedAt:string;documentHash:string};
const payFields: Record<TemplateKind,FieldKey[]> = {
  social:['probationMonths','probationBase','probationPerformance','regularBase','regularPerformance','overseasDailyAllowance'],
  campus:['probationMonthly','regularMonthly','overseasDailyAllowance','salaryMonths'],
};
const numeric = (value:unknown) => typeof value === 'string' && /^\d{1,9}(?:\.\d{1,2})?$/.test(value) ? Number(value) : NaN;
function beijingDay(value:unknown) {
  if (typeof value !== 'string') return '';
  if (/^\d{4}-\d{2}-\d{2}(?:$|[T ]\d{2}:\d{2}(?::\d{2})?$)/.test(value)) return value.slice(0,10);
  const time = Date.parse(value);
  return Number.isFinite(time) ? new Date(time + 8*3_600_000).toISOString().slice(0,10) : '';
}
function instant(value:unknown) {
  if(typeof value!=='string')return NaN;
  return Date.parse(/^\d{4}-\d\d-\d\d[ T]\d\d:\d\d(?::\d\d)?$/.test(value) ? value.replace(' ','T')+'+08:00' : value);
}
export async function verifyFinalOffer(source:ApprovedOfferSource, kind:TemplateKind, values:Partial<Record<FieldKey,string>>, position:string,
  hash:string, size:number, now:string, readHash:typeof approvedFileHash|undefined, bound:{candidate:boolean;position:boolean}, widgets:FeishuOfferWidgetMap=DEFAULT_FEISHU_OFFER_WIDGETS):Promise<OfferApprovalProof|null> {
  if (!readHash || !source.finalFile || !/^[a-f0-9]{64}$/.test(hash) || source.status !== 'APPROVED'
    || !Number.isFinite(Date.parse(source.approvedAt)) || Date.parse(source.approvedAt) > Date.parse(now)) return null;
  const controls = new Map(source.fields.map(f => [f.id,f.value]));
  const day = beijingDay(controls.get(widgets.reportAt));
  const name=controls.get(widgets.candidateName), role=controls.get(widgets.positionTitle);
  const samePerson=name===undefined || name==='' ? bound.candidate : name===values.candidateName;
  const sameRole=role===undefined || role==='' ? bound.position : role===values.positionTitle;
  if (!day || day!==beijingDay(values.reportAt) || day < beijingDay(now) || !samePerson || !sameRole
    || !position.trim() || position.trim()!==values.positionTitle) return null;
  const scheduled = controls.get(widgets.reportAt);
  if (typeof scheduled === 'string' && /[ T]\d{2}:\d{2}/.test(scheduled) && instant(scheduled)!==instant(values.reportAt)) return null;
  const approved = approvalControlValues(source.fields);
  if (kind === 'campus') {
    const months = source.fields.filter(f => f.name === '薪资月数' && ['number','input'].includes(f.type));
    if (months.length === 1) approved.salaryMonths=String(months[0].value);
  }
  if (payFields[kind].some(key => numeric(approved[key]) !== numeric(values[key]))) return null;
  if (kind==='social') for (const [total,base,bonus] of [['probationMonthly','probationBase','probationPerformance'],['regularMonthly','regularBase','regularPerformance']] as const) {
    if (approved[total] && Math.round(100*numeric(approved[total])) !== Math.round(100*numeric(values[base])) + Math.round(100*numeric(values[bonus]))) return null;
  }
  const expiration = source.fields.filter(f => ['审批有效期至','录用审批有效期至'].includes(f.name));
  if (expiration.length > 0 && (expiration.length !== 1 || !['date','dateTime'].includes(expiration[0].type)
    || typeof expiration[0].value !== 'string' || !beijingDay(expiration[0].value)
    || (expiration[0].type === 'date' ? beijingDay(expiration[0].value) < beijingDay(now) : !(instant(expiration[0].value) > instant(now))))) return null;
  try { if (await readHash(source.finalFile,size) !== hash) return null; } catch { return null; }
  return {fieldId:source.finalFile.fieldId,sourceHash:source.sourceHash,approvalCode:source.approvalCode,instanceCode:source.instanceCode,
    approvedAt:source.approvedAt,documentHash:hash};
}
