import { DEFAULT_FEISHU_OFFER_WIDGETS, type FeishuOfferWidgetMap } from '../../db/core/integrationMappings';
import { approvedFinalFile, approvedRecordId, offerApprovalField, type ApprovedFinalFile } from './approvedOfferFile';
import type { TenantScope } from '../../db/accountGroupTypes';
import type { ApprovalFormField } from '../recruitmentOffer/contract';
import { approvalControlValues, offerDepartmentValue, OFFER_FIELD_LABELS } from '../recruitmentOffer/preparation';
import type { OfferSourceMatches } from '../recruitmentOffer/delivery';
import { FeishuError, tenantToken, type FeishuConfig } from './feishuClient';
import { normalizeOfferPhone } from './botRosterContacts';
export { normalizeOfferPhone } from './botRosterContacts';

export type InstanceReference = Readonly<{ kind: 'instance_code' | 'internal_id'; value: string }>;
export type FormJson = null | boolean | number | string | readonly FormJson[] | { readonly [key: string]: FormJson };
export type OfferApprovalDefinition = Readonly<{ approvalCode: string; approvalName: string; status: 'ACTIVE'; fields: readonly Readonly<{ id: string; name: string; type: string }>[] }>;
export async function readOfferApprovalDefinition(input: { config: FeishuConfig; currentScope: Pick<TenantScope, 'accountGroupId'>; approvalCode: string }): Promise<OfferApprovalDefinition> {
  const config = { ...input.config }, approvalCode = input.approvalCode;
  if (!config.groupId || config.groupId !== input.currentScope.accountGroupId) return fail('OFFER_TENANT_MISMATCH');
  if (!config.appId || !config.appSecret || !config.tenantKey) return fail('OFFER_CONFIG_INVALID');
  if (!CODE.test(approvalCode) || /^\d+$/.test(approvalCode)) return fail('OFFER_APPROVAL_ALLOWLIST_INVALID');
  const definition = await readApi(`approvals/${encodeURIComponent(approvalCode)}`, await tenantToken(config));
  if (definition.approval_code !== undefined && definition.approval_code !== approvalCode) return fail('OFFER_APPROVAL_DEFINITION_MISMATCH');
  if (definition.status !== 'ACTIVE') return fail('OFFER_APPROVAL_DEFINITION_INACTIVE');
  if (typeof definition.approval_name !== 'string' || !definition.approval_name.trim()) return fail('OFFER_APPROVAL_RESPONSE_INVALID');
  const fields = Object.freeze(parseForm(definition.form).map(field => {
    if (typeof field.name !== 'string' || typeof field.type !== 'string' || !field.name.trim() || !field.type) return fail('OFFER_FORM_INVALID');
    return Object.freeze({ id: field.id as string, name: field.name, type: field.type });
  }));
  return Object.freeze({ approvalCode, approvalName: definition.approval_name, status: 'ACTIVE', fields });
}
export type ApprovedOfferSource = Readonly<{
  groupId: string; tenantKey: string; appId: string;
  instanceCode: string; approvalCode: string; approvalName: string;
  status: 'APPROVED'; approvedAt: string;
  fields: readonly ApprovalFormField[];
  formSnapshot: readonly FormJson[];
  sourceHash: string;
  finalFile?: ApprovedFinalFile;
  candidateRecordId?:string|null; positionRecordId?:string|null;
}>;
const CODE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/;
const fail = (code: string): never => { throw new FeishuError(code); };
export function mappedOfferControlValues(fields: readonly ApprovalFormField[], widgets: FeishuOfferWidgetMap) {
 const values = approvalControlValues(fields);
 for (const key of ['candidateName','positionTitle','department','reportAt'] as const) {
  if (widgets[key] === DEFAULT_FEISHU_OFFER_WIDGETS[key]) continue;
  const field = fields.find(control => control.id === widgets[key]);
  const value = field && approvalControlValues([{ ...field, name: OFFER_FIELD_LABELS[key] }])[key];
  if (value) values[key] = value;
  else delete values[key];
 }
 return values;
}
/** Bounded definition scan; never returns another candidate's form or raw values. */
export async function findApprovedOfferSources(input:{config:FeishuConfig;currentScope:Pick<TenantScope,'accountGroupId'>;approvalCode:string;candidateName:string;candidatePhone:string;now?:Date;widgets?:FeishuOfferWidgetMap}):Promise<OfferSourceMatches>{
 const widgets=input.widgets??DEFAULT_FEISHU_OFFER_WIDGETS;
 if(!input.config.groupId||input.config.groupId!==input.currentScope.accountGroupId)return fail('OFFER_TENANT_MISMATCH');
 if(!input.config.appId||!input.config.appSecret||!input.config.tenantKey)return fail('OFFER_CONFIG_INVALID');
 const candidatePhone=normalizeOfferPhone(input.candidatePhone);
 if(!input.candidateName.trim()||!candidatePhone)return fail('OFFER_CANDIDATE_IDENTITY_REQUIRED');
 if(!CODE.test(input.approvalCode)||/^\d+$/.test(input.approvalCode))return fail('OFFER_APPROVAL_ALLOWLIST_INVALID');
 const end=(input.now??new Date()).getTime();
 const params=new URLSearchParams({approval_code:input.approvalCode,page_size:'20',start_time:String(end-90*86400000),end_time:String(end)});
 const data=await readApi(`instances?${params}`,await tenantToken(input.config));
 if(!Array.isArray(data.instance_code_list)||data.instance_code_list.some(code=>typeof code!=='string'||!CODE.test(code)||/^\d+$/.test(code)))return fail('OFFER_APPROVAL_RESPONSE_INVALID');
 const codes=[...new Set(data.instance_code_list as string[])].slice(0,20),items:OfferSourceMatches['items']=[];
 for(let offset=0;offset<codes.length;offset+=4){
  const batch=await Promise.all(codes.slice(offset,offset+4).map(async code=>{
   let source:ApprovedOfferSource;
   try{source=await readApprovedOfferApproval({config:input.config,currentScope:input.currentScope,instanceReference:code,allowedApprovalCodes:[input.approvalCode]});}
   catch(error){if(error instanceof FeishuError&&['OFFER_APPROVAL_NOT_APPROVED','HTTP_404','API_1390003'].includes(error.code))return null;throw error;}
   const fields=new Map(source.fields.map(field=>[field.id,field.value]));
   const name=fields.get(widgets.candidateName),phone=fields.get(widgets.candidatePhone),position=fields.get(widgets.positionTitle);
   if(name!==input.candidateName||normalizeOfferPhone(phone)!==candidatePhone)return null;
   return {instanceCode:source.instanceCode,approvalCode:source.approvalCode,approvalName:source.approvalName,approvedAt:source.approvedAt,candidateName:name as string,positionTitle:typeof position==='string'?position:'',values:mappedOfferControlValues(source.fields,widgets)};
  }));
  for(const match of batch)if(match)items.push(match);
 }
 return {items:items.sort((a,b)=>b.approvedAt.localeCompare(a.approvedAt)),scanned:codes.length,truncated:Boolean(data.has_more)||data.instance_code_list.length>=20};
}

/** Separate, privileged discovery flow: the service must authorize and filter results before returning them. */
export async function findApprovedOfferSourcesByName(input:{config:FeishuConfig;currentScope:Pick<TenantScope,'accountGroupId'>;approvalCode:string;query:string;now?:Date;widgets?:FeishuOfferWidgetMap}):Promise<OfferSourceMatches>{
 const widgets=input.widgets??DEFAULT_FEISHU_OFFER_WIDGETS;
 if(!input.config.groupId||input.config.groupId!==input.currentScope.accountGroupId)return fail('OFFER_TENANT_MISMATCH');
 if(!input.config.appId||!input.config.appSecret||!input.config.tenantKey)return fail('OFFER_CONFIG_INVALID');
 const query=typeof input.query==='string'?input.query.trim():'';
 if(!query||query.length>100)return fail('OFFER_CANDIDATE_IDENTITY_REQUIRED');
 if(!CODE.test(input.approvalCode)||/^\d+$/.test(input.approvalCode))return fail('OFFER_APPROVAL_ALLOWLIST_INVALID');
 const end=(input.now??new Date()).getTime(),token=await tenantToken(input.config),codes=new Set<string>(),tokens=new Set<string>();
 let pageToken='',truncated=false;
 for(let page=0;page<5;page++){
  const params=new URLSearchParams({approval_code:input.approvalCode,page_size:'20',start_time:String(end-90*86400000),end_time:String(end)});
  if(pageToken)params.set('page_token',pageToken);
  const data=await readApi(`instances?${params}`,token);
  if(!Array.isArray(data.instance_code_list)||data.instance_code_list.some(code=>typeof code!=='string'||!CODE.test(code)||/^\d+$/.test(code)))return fail('OFFER_APPROVAL_RESPONSE_INVALID');
  for(const code of data.instance_code_list as string[])if(codes.size<100)codes.add(code);
  truncated=Boolean(data.has_more)||data.instance_code_list.length>20;
  if(!data.has_more)break;
  if(codes.size>=100||typeof data.page_token!=='string'||!data.page_token||data.page_token.length>2000||tokens.has(data.page_token))break;
  pageToken=data.page_token;tokens.add(pageToken);
 }
 const items:OfferSourceMatches['items']=[],listed=[...codes];
 for(let offset=0;offset<listed.length;offset+=4){
  const batch=await Promise.all(listed.slice(offset,offset+4).map(async code=>{
   let source:ApprovedOfferSource;
   try{source=await readApprovedOfferApproval({config:input.config,currentScope:input.currentScope,instanceReference:code,allowedApprovalCodes:[input.approvalCode]});}
   catch(error){if(error instanceof FeishuError&&['OFFER_APPROVAL_NOT_APPROVED','HTTP_404','API_1390003'].includes(error.code))return null;throw error;}
   const fields=new Map(source.fields.map(field=>[field.id,field.value])),name=fields.get(widgets.candidateName),position=fields.get(widgets.positionTitle),department=offerDepartmentValue(source.fields.find(field=>field.id===widgets.department));
   if(typeof name!=='string'||!name.normalize('NFKC').toLocaleLowerCase().includes(query.normalize('NFKC').toLocaleLowerCase())||!normalizeOfferPhone(fields.get(widgets.candidatePhone)))return null;
   const values=mappedOfferControlValues(source.fields,widgets);
   // Access filtering uses the configured department ID, never a coincidentally matching display label.
   values.candidateName=name;values.positionTitle=typeof position==='string'?position:'';values.department=typeof department==='string'?department:'';
   return {instanceCode:source.instanceCode,approvalCode:source.approvalCode,approvalName:source.approvalName,approvedAt:source.approvedAt,candidateName:name,positionTitle:values.positionTitle,values};
  }));
  for(const item of batch)if(item)items.push(item);
 }
 return {items:items.sort((a,b)=>b.approvedAt.localeCompare(a.approvedAt)),scanned:listed.length,truncated};
}

function referenceValue(value: string): InstanceReference {
  if (!CODE.test(value)) return fail('OFFER_INSTANCE_REFERENCE_INVALID');
  return { kind: /^\d+$/.test(value) ? 'internal_id' : 'instance_code', value };
}
function singleParameter(params: URLSearchParams, key: string): string | null {
  const values = params.getAll(key);
  if (values.length > 1) return fail('OFFER_INSTANCE_REFERENCE_INVALID');
  return values[0] ?? null;
}
/** Parse only known approval links; short links must be resolved separately by a trusted operator. */
export function parseInstanceReference(reference: string): InstanceReference {
  const text = reference.trim();
  if (CODE.test(text)) return referenceValue(text);
  let url: URL;
  try { url = new URL(text); } catch { return fail('OFFER_INSTANCE_REFERENCE_INVALID'); }
  if (url.protocol !== 'https:' || url.hostname !== 'applink.feishu.cn' || url.port || url.username || url.password || url.hash ||
      url.pathname !== '/client/mini_program/open') return fail('OFFER_INSTANCE_REFERENCE_INVALID');
  if (singleParameter(url.searchParams, 'appId') !== 'cli_example_approval') return fail('OFFER_INSTANCE_REFERENCE_INVALID');
  const path = singleParameter(url.searchParams, 'path');
  if (!path || !path.startsWith('pc/pages/in-process/index?')) return fail('OFFER_INSTANCE_REFERENCE_INVALID');
  const nested = new URLSearchParams(path.slice('pc/pages/in-process/index?'.length));
  const code = singleParameter(nested, 'instance_code');
  const id = singleParameter(nested, 'instanceId');
  if (Boolean(code) === Boolean(id) || path.includes('#')) return fail('OFFER_INSTANCE_REFERENCE_INVALID');
  const parsed = referenceValue(code ?? id!);
  if (code && parsed.kind !== 'instance_code') return fail('OFFER_INSTANCE_CODE_REQUIRED');
  return parsed;
}

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
async function readApi(path: string, token: string): Promise<Record<string, unknown>> {
  let response: Response;
  try {
    response = await fetch(`https://open.feishu.cn/open-apis/approval/v4/${path}`, {
      method: 'GET', headers: { Authorization: `Bearer ${token}` }, redirect: 'manual', signal: AbortSignal.timeout(12000),
    });
  } catch { throw new FeishuError('NETWORK', true); }
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) throw new FeishuError(`HTTP_${response.status}`, response.status === 429 || response.status >= 500);
  if (!record(body) || body.code !== 0 || !record(body.data)) {
    const code = record(body) && typeof body.code === 'number' && Number.isInteger(body.code) ? body.code : null;
    throw new FeishuError(code === null ? 'OFFER_APPROVAL_RESPONSE_INVALID' : `API_${code}`, code === 99991400);
  }
  return body.data;
}
function parseForm(value: unknown): Record<string, unknown>[] {
  if (typeof value !== 'string' || value.length > 2_000_000) return fail('OFFER_FORM_INVALID');
  let parsed: unknown;
  try { parsed = JSON.parse(value); } catch { return fail('OFFER_FORM_INVALID'); }
  if (!Array.isArray(parsed) || !parsed.length || parsed.length > 2000) return fail('OFFER_FORM_INVALID');
  const seen = new Set<string>();
  for (const field of parsed) {
    if (!record(field) || typeof field.id !== 'string' || !field.id.trim() || seen.has(field.id)) return fail('OFFER_FORM_INVALID');
    seen.add(field.id);
  }
  return parsed as Record<string, unknown>[];
}
function canonical(value: unknown, depth = 0): FormJson {
  if (depth > 50) return fail('OFFER_FORM_INVALID');
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (Array.isArray(value)) return Object.freeze(value.map(item => canonical(item, depth + 1)));
  if (!record(value)) return fail('OFFER_FORM_INVALID');
  const result: Record<string, FormJson> = Object.create(null);
  for (const key of Object.keys(value).sort()) result[key] = canonical(value[key], depth + 1);
  return Object.freeze(result);
}
function completedAt(value: unknown): string {
  if (typeof value !== 'string' || !/^\d{13}$/.test(value)) return fail('OFFER_APPROVAL_TIME_INVALID');
  const milliseconds = Number(value);
  if (!Number.isSafeInteger(milliseconds) || milliseconds <= 0) return fail('OFFER_APPROVAL_TIME_INVALID');
  return new Date(milliseconds).toISOString();
}

/** Server-only caller supplies trusted config, session scope and a server-owned definition allowlist. */
export async function readApprovedOfferApproval(input: {
  config: FeishuConfig; currentScope: Pick<TenantScope, 'accountGroupId'>;
  instanceReference: string; allowedApprovalCodes: readonly string[];
}): Promise<ApprovedOfferSource> {
  const config = { ...input.config };
  if (!config.groupId || config.groupId !== input.currentScope.accountGroupId) return fail('OFFER_TENANT_MISMATCH');
  if (!config.appId || !config.appSecret || !config.tenantKey) return fail('OFFER_CONFIG_INVALID');
  const allowed = new Set(input.allowedApprovalCodes);
  if (!allowed.size || [...allowed].some(code => !CODE.test(code) || /^\d+$/.test(code))) return fail('OFFER_APPROVAL_ALLOWLIST_INVALID');
  const reference = parseInstanceReference(input.instanceReference);
  if (reference.kind !== 'instance_code') return fail('OFFER_INSTANCE_CODE_REQUIRED');
  const token = await tenantToken(config);
  const instance = await readApi(`instances/${encodeURIComponent(reference.value)}`, token);
  if (instance.instance_code !== undefined && instance.instance_code !== reference.value) return fail('OFFER_INSTANCE_MISMATCH');
  if (instance.reverted === true || instance.status !== 'APPROVED') return fail('OFFER_APPROVAL_NOT_APPROVED');
  if (typeof instance.approval_code !== 'string' || !allowed.has(instance.approval_code)) return fail('OFFER_APPROVAL_NOT_ALLOWED');
  const approvalCode = instance.approval_code;
  const approvedAt = completedAt(instance.end_time);
  const form = parseForm(instance.form);
  const definition = await readApi(`approvals/${encodeURIComponent(approvalCode)}`, token);
  if (definition.approval_code !== undefined && definition.approval_code !== approvalCode) return fail('OFFER_APPROVAL_DEFINITION_MISMATCH');
  const definitionFields = parseForm(definition.form);
  const widgets = new Map(definitionFields.map(field => [field.id, field]));
  const formSnapshot = Object.freeze([...form].sort((a, b) => String(a.id) < String(b.id) ? -1 : 1).map(field => canonical(field)));
  const fields = Object.freeze(formSnapshot.map(snapshot => {
    const field = snapshot as Record<string, FormJson>;
    if (typeof field.id !== 'string') return fail('OFFER_FORM_INVALID');
    const widget = widgets.get(field.id);
    const name = field.name ?? widget?.name;
    const type = field.type ?? widget?.type;
    if (typeof name !== 'string' || typeof type !== 'string' || !type || !Object.hasOwn(field, 'value')) return fail('OFFER_FORM_INVALID');
    return Object.freeze({ id: field.id, name, type, value: field.value });
  }));
  const source = {
    groupId: config.groupId, tenantKey: config.tenantKey, appId: config.appId,
    instanceCode: reference.value, approvalCode,
    approvalName: typeof definition.approval_name === 'string' ? definition.approval_name : '',
    status: 'APPROVED' as const, approvedAt, fields, formSnapshot,
  };
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(canonical(source))));
  const sourceHash = Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('');
  const finalFile = definition.status === 'ACTIVE' ? approvedFinalFile(definitionFields,form,offerApprovalField('FINAL_ATTACHMENT')) : undefined;
  const candidateRecordId=approvedRecordId(definitionFields,form,offerApprovalField('CANDIDATE_ID'),'Forge 候选人 ID');
  const positionRecordId=approvedRecordId(definitionFields,form,offerApprovalField('POSITION_ID'),'Forge 招聘岗位 ID');
  return Object.freeze({ ...source, sourceHash, ...(finalFile && {finalFile}), ...(candidateRecordId!==undefined && {candidateRecordId}), ...(positionRecordId!==undefined && {positionRecordId}) });
}
