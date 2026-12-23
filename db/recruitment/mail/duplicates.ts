import type { TenantScope } from "../../accountGroupTypes";
import { mailAccess, canReviewCompanyMail } from "../mailTenancy";
import { publicInbox } from "./shared";
import type { InboxRow } from "./types";

export function normalizedMailPhone(value: string) { return value.trim().replace(/[ \-()+]/g, ""); }

export const legacyMailDuplicateSql = `SELECT id FROM recruitment_library_records WHERE account_group_id=?1 AND (lower(username)=lower(?2) OR ?7=1) AND kind IN ('talent','talent-map') AND json_valid(payload) AND (
  (?3<>'' AND (?3=lower(trim(COALESCE(json_extract(payload,'$.candidateEmail'),''))) OR ?3=lower(trim(COALESCE(json_extract(payload,'$.email'),''))))) OR
  (?4<>'' AND (?4=replace(replace(replace(replace(replace(COALESCE(json_extract(payload,'$.candidatePhone'),''),' ',''),'-',''),'(',''),')',''),'+','') OR ?4=replace(replace(replace(replace(replace(COALESCE(json_extract(payload,'$.phone'),''),' ',''),'-',''),'(',''),')',''),'+',''))))
  UNION SELECT talent_record_id AS id FROM recruitment_mail_inbox WHERE account_group_id=?1 AND (connection_id=?5 OR ?7=1) AND ?6<>'' AND sha256=?6 AND talent_record_id<>''`;

export async function findDuplicateTalents(db: D1Database, ownerUsername: string, connection: string, email: string, phone: string, sha256: string, scope: TenantScope) {
  await mailAccess(db, scope.actorUsername, scope);
  const result = await db.prepare(legacyMailDuplicateSql).bind(scope.accountGroupId, ownerUsername, email.trim().toLowerCase(), normalizedMailPhone(phone), connection, sha256, Number(canReviewCompanyMail(scope))).all<{id:string}>();
  return (result.results || []).map(item => item.id);
}

const duplicatePhoneSql = "replace(replace(replace(replace(replace(c.phone,' ',''),'-',''),'(',''),')',''),'+','')";

export const modernDuplicateSql = `SELECT c.id,c.name,c.email,c.phone, (SELECT m.legacy_id FROM recruitment_legacy_id_map m JOIN recruitment_library_records l ON l.account_group_id=m.account_group_id AND l.id=m.legacy_id AND l.kind IN ('talent','talent-map') WHERE m.account_group_id=c.account_group_id AND m.legacy_type='talent' AND m.target_type='candidate' AND m.target_id=c.id ORDER BY m.created_at,m.legacy_id LIMIT 1) AS legacy_id,
  EXISTS(SELECT 1 FROM recruitment_documents d WHERE d.account_group_id=c.account_group_id AND d.entity_type='candidate' AND d.entity_id=c.id AND d.deleted_at='' AND d.sha256=?4 AND ?4<>'') AS hash_match
  FROM recruitment_candidates c WHERE c.account_group_id=?1 AND c.deleted_at='' AND
  ((?2<>'' AND lower(trim(c.email))=?2) OR (?3<>'' AND ${duplicatePhoneSql}=?3) OR EXISTS(SELECT 1 FROM recruitment_documents d WHERE d.account_group_id=c.account_group_id AND d.entity_type='candidate' AND d.entity_id=c.id AND d.deleted_at='' AND d.sha256=?4 AND ?4<>''))`;

export function combineMailMatches(matches:Array<{id:string;name:string;reasons:string[];candidateId?:string}>) {
  const result = new Map<string,{id:string;name:string;reasons:string[];candidateId?:string}>();
  for (const match of matches) {const previous=result.get(match.id); result.set(match.id, previous ? {...previous,candidateId:previous.candidateId || match.candidateId,reasons:[...new Set([...previous.reasons,...match.reasons])]} : match);}
  return [...result.values()];
}

export function legacyMailMatchReasons(payload: string, item: InboxRow) {
  let data: Record<string,unknown> = {};
  try { data = JSON.parse(payload) as Record<string,unknown>; } catch { /* 损坏的档案无法用于匹配联系方式。 */ }
  const email = item.candidate_email.trim().toLowerCase(), phone = normalizedMailPhone(item.candidate_phone);
  const hasEmail = email && [data.candidateEmail,data.email].some(value => typeof value === "string" && value.trim().toLowerCase() === email);
  const hasPhone = phone && [data.candidatePhone,data.phone].some(value => typeof value === "string" && normalizedMailPhone(value) === phone);
  return [...(hasEmail ? ["邮箱一致"] : []), ...(hasPhone ? ["电话一致"] : []), ...(!hasEmail && !hasPhone ? ["简历文件哈希一致"] : [])];
}

export async function modernMailDuplicates(db:D1Database, group:string, item:InboxRow) {
  const rows = await db.prepare(modernDuplicateSql).bind(group,item.candidate_email.trim().toLowerCase(),normalizedMailPhone(item.candidate_phone),item.sha256).all<{id:string;name:string;email:string;phone:string;legacy_id:string|null;hash_match:number}>();
  return (rows.results || []).map(row => ({id: row.legacy_id || `candidate:${row.id}`, candidateId:row.id, name:row.name || "未命名候选人", reasons: [
    ...(item.candidate_email.trim() && row.email.trim().toLowerCase() === item.candidate_email.trim().toLowerCase() ? ["邮箱一致"] : []),
    ...(item.candidate_phone.trim() && normalizedMailPhone(row.phone) === normalizedMailPhone(item.candidate_phone) ? ["电话一致"] : []),
    ...(row.hash_match ? ["简历文件哈希一致"] : [])]}));
}

export async function publicInboxWithDuplicates(db:D1Database, scope:TenantScope, row:InboxRow) {
  const ids = await findDuplicateTalents(db, scope.actorUsername, row.connection_id, row.candidate_email, row.candidate_phone, row.sha256, scope);
  const people = ids.length ? await db.prepare("SELECT l.id,l.title,l.payload,m.target_id AS candidate_id FROM recruitment_library_records l LEFT JOIN recruitment_legacy_id_map m ON m.account_group_id=l.account_group_id AND m.legacy_type='talent' AND m.legacy_id=l.id AND m.target_type='candidate' WHERE l.account_group_id=? AND (lower(l.username)=lower(?) OR ?=1) AND l.id IN (SELECT value FROM json_each(?))").bind(scope.accountGroupId,scope.actorUsername,Number(canReviewCompanyMail(scope)),JSON.stringify(ids)).all<{id:string;title:string;payload:string;candidate_id:string|null}>() : {results:[]};
  const modern = await modernMailDuplicates(db,scope.accountGroupId,row);
  return {...publicInbox(row), duplicateTalentIds:ids, duplicateMatches:combineMailMatches([...(people.results||[]).map(p=>({id:p.id,name:p.title,reasons:legacyMailMatchReasons(p.payload,row),candidateId:p.candidate_id || undefined})),...modern])};
}
