import type { TenantScope } from "../../accountGroupTypes";
import {
  mailAccess,
  canReviewCompanyMail,
  mailConnectionCheck,
  mailInboxReadPredicate,
  validateInteractiveMailAuthorization,
} from "../mailTenancy";
import { mailAnalysisReport, type MailAnalysisVersion } from "../../../lib/recruitment/mailAnalysisReport";
import { mailReportRows } from "../mailReportRows";
import { normalizePositionTitle } from "../mailPositionIntent";
import { assessStoredMailPosition, mailPositionCatalog } from "../mailPositionCatalog";
import type { FeishuSmtpInput } from "../../feishuSmtp";
import { DomainError, expectedHttpError } from "../../../lib/server/httpErrors";
import { storedObjectBelongsToGroup } from "../../fileCompensations";
import { decryptSecret, publicConnection, ownConnection } from "./oauth";
import { normalizedMailPhone, combineMailMatches, legacyMailMatchReasons } from "./duplicates";
import { pendingAutomaticPosition } from "./positions";
import { getD1, initialize, jsonArray, publicInbox } from "./shared";
import type { ConnectionRow, InboxRow, RunRow, FitAnalysis } from "./types";

// feishuSmtp 依赖 Workers 专属的 cloudflare:sockets，仅在实际发信时动态加载。
type SendFeishuSmtpMail = typeof import("../../feishuSmtp").sendFeishuSmtpMail;

export type OfferMailSnapshot = { connectionId: string; ownerUsername: string; email: string; identityHash: string };

export type OfferMailSender = { snapshot: OfferMailSnapshot; check: D1PreparedStatement;
  send: (input: Omit<FeishuSmtpInput, 'credentials'>) => ReturnType<SendFeishuSmtpMail> };

export async function offerMailSender(db: D1Database, context: TenantScope, preparedScopeJson?: string): Promise<OfferMailSender> {
  const scope = await mailAccess(db, context.actorUsername, context);
  const row = await db.prepare("SELECT * FROM recruitment_mail_connections WHERE account_group_id=? AND lower(owner_username)=lower(?) AND provider='feishu_imap' AND status='connected'")
    .bind(scope.accountGroupId, scope.actorUsername).first<ConnectionRow>();
  if (!row?.app_secret_cipher) throw new DomainError({code: 'OFFER_MAIL_NOT_CONFIGURED', status: 409,
    publicMessage: '当前账号尚未连接可用的飞书邮箱。请先在简历收件箱配置飞书邮箱和第三方客户端专用密码，再生成录用通知书。',
    reasonCode: 'offer_mail_not_configured'});
  await validateInteractiveMailAuthorization(db,scope,row);
  // 会话续期时，已审批邮箱的指纹保持稳定。
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify([row.id,row.owner_username,row.provider,row.app_id,row.app_secret_cipher,preparedScopeJson ?? row.execution_scope,row.status])));
  const identityHash = Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2,'0')).join('');
  return { snapshot: { connectionId: row.id, ownerUsername: row.owner_username, email: row.app_id, identityHash },
    check: mailConnectionCheck(db, scope, row),
    send: async input => {
      await mailAccess(db, scope.actorUsername, scope);
      const current = await db.prepare("SELECT app_secret_cipher FROM recruitment_mail_connections WHERE account_group_id=? AND id=? AND lower(owner_username)=lower(?) AND provider='feishu_imap' AND status='connected' AND app_id=? AND app_secret_cipher=? AND execution_scope=?")
        .bind(scope.accountGroupId,row.id,scope.actorUsername,row.app_id,row.app_secret_cipher,row.execution_scope).first<{app_secret_cipher:string}>();
      if (!current) throw expectedHttpError('state_conflict');
      const { sendFeishuSmtpMail } = await import("../../feishuSmtp");
      return sendFeishuSmtpMail({ ...input, credentials: { email: row.app_id, appPassword: await decryptSecret(current.app_secret_cipher) } });
    } };
}

function publicRun(row: RunRow) {
  return {
    id: row.id,
    triggerType: row.trigger_type,
    status: row.status,
    scannedCount: Number(row.scanned_count) || 0,
    importedCount: Number(row.imported_count) || 0,
    skippedCount: Number(row.skipped_count) || 0,
    errorMessage: row.error_message,
    actorUsername: row.actor_username,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
  };
}

export async function getPersonalRecruitmentMailQueue(username: string, context?: TenantScope | null) {
  const db = getD1();
  if (!db) return null;
  const scope = await mailAccess(db, username, context);
  await initialize(db);
  const row = await db.prepare(`SELECT COUNT(*) AS total, MIN(NULLIF(i.received_at,'')) AS oldest
    FROM recruitment_mail_inbox i JOIN recruitment_mail_connections c
      ON c.account_group_id=i.account_group_id AND c.id=i.connection_id
    WHERE i.account_group_id=? AND (lower(c.owner_username)=lower(?) OR ?=1) AND i.status IN ('needs_review','duplicate','blocked','error')`)
    .bind(scope.accountGroupId, scope.actorUsername, Number(canReviewCompanyMail(scope))).first<{total: number; oldest: string | null}>();
  return { total: Number(row?.total || 0), oldest: row?.oldest || "" };
}

export async function listRecruitmentMailWorkspace(username: string, context?: TenantScope | null, view?: "unlinked" | "workspace" | "workspace-unlinked", itemId?: string) {
  const db = getD1();
  if (!db) return { connection: null, inbox: [], runs: [] };

  const scope = await mailAccess(db, username, context);
  const group = scope.accountGroupId;
  await initialize(db);
  const connection=await ownConnection(db,scope);
  const read = mailInboxReadPredicate(scope);
  const indexOnly = view === "workspace" || view === "workspace-unlinked";
  const unlinked = view === "unlinked" || view === "workspace-unlinked";
  const columns = indexOnly ? `i.id,i.account_group_id,i.connection_id,i.sender_name,i.sender_email,i.subject,i.received_at,
    i.file_name,i.content_type,i.file_size,i.object_key,i.sha256,i.status,i.candidate_name,i.candidate_email,i.candidate_phone,
    i.linked_job_ids,i.suggested_job_ids,i.job_decision,i.job_reason,i.duplicate_talent_ids,i.talent_record_id,
    i.attempt_count,i.reviewed_by,i.reviewed_at,i.created_at,i.updated_at,'' AS resume_excerpt,'' AS review_note,'' AS error_message` : "i.*";
  const [inbox, runs] = await Promise.all([
    db.prepare(`SELECT ${columns},c.owner_username AS mailbox_owner_username FROM recruitment_mail_inbox i
      JOIN recruitment_mail_connections c ON c.account_group_id=i.account_group_id AND c.id=i.connection_id
      WHERE ${read.sql} AND i.status<>'deleted' ${itemId === undefined ? "" : "AND i.id=?"}
      ${unlinked ? "AND i.job_decision<>'reserve' AND i.status IN ('approved','merged')" : ''}
      ORDER BY CASE i.status WHEN 'needs_review' THEN 0 WHEN 'error' THEN 1 WHEN 'duplicate' THEN 2 ELSE 3 END,i.received_at DESC,i.created_at DESC,i.id
      ${read.overview || view ? '' : 'LIMIT 160'}`).bind(...read.bindings, ...(itemId === undefined ? [] : [itemId])).all<InboxRow & {mailbox_owner_username:string}>(),
    connection ? db.prepare("SELECT * FROM recruitment_mail_runs WHERE recruitment_mail_runs.account_group_id=?1 AND ( connection_id=?2 ) ORDER BY started_at DESC LIMIT 30").bind(group,connection.id).all<RunRow>() : Promise.resolve({results:[] as RunRow[]}),
  ]);
  const rawRows = inbox.results ?? [];
  const reviewCompany = canReviewCompanyMail(scope);
  const [positionResult, legacyResult, candidateResult, hashResult, inboxHashResult] = await Promise.all([
    mailPositionCatalog(db, scope),
    db.prepare("SELECT id,title,payload FROM recruitment_library_records WHERE account_group_id=? AND (lower(username)=lower(?) OR ?=1) AND kind IN ('talent','talent-map')").bind(group,scope.actorUsername,Number(reviewCompany)).all<{id:string;title:string;payload:string}>(),
    db.prepare("SELECT c.id,c.name,c.email,c.phone,(SELECT m.legacy_id FROM recruitment_legacy_id_map m JOIN recruitment_library_records l ON l.account_group_id=m.account_group_id AND l.id=m.legacy_id AND l.kind IN ('talent','talent-map') WHERE m.account_group_id=c.account_group_id AND m.legacy_type='talent' AND m.target_type='candidate' AND m.target_id=c.id ORDER BY m.created_at,m.legacy_id LIMIT 1) AS legacy_id FROM recruitment_candidates c WHERE c.account_group_id=? AND c.deleted_at=''").bind(group).all<{id:string;name:string;email:string;phone:string;legacy_id:string|null}>(),
    db.prepare("SELECT entity_id,sha256 FROM recruitment_documents WHERE account_group_id=? AND entity_type='candidate' AND sha256<>'' AND deleted_at=''").bind(group).all<{entity_id:string;sha256:string}>(),
    db.prepare("SELECT i.connection_id,i.sha256,i.talent_record_id FROM recruitment_mail_inbox i JOIN recruitment_mail_connections c ON c.account_group_id=i.account_group_id AND c.id=i.connection_id WHERE i.account_group_id=? AND (lower(c.owner_username)=lower(?) OR ?=1) AND i.sha256<>'' AND i.talent_record_id<>''").bind(group,scope.actorUsername,Number(reviewCompany)).all<{connection_id:string;sha256:string;talent_record_id:string}>(),
  ]);
  const positions = positionResult, legacy = legacyResult.results || [], candidates = candidateResult.results || [], hashes = hashResult.results || [];
  const suggestions = (value:string) => {const text=normalizePositionTitle(value); return positions.filter(p => normalizePositionTitle(p.title).length>=2 && text.includes(normalizePositionTitle(p.title))).map(p=>p.id);};
  const oldHashes = new Map<string,string[]>();
  const hashKey=(connection:string,hash:string)=>reviewCompany ? hash : connection+"\0"+hash;
  for (const row of inboxHashResult.results || []) if (row.sha256 && row.talent_record_id) {
    const key=hashKey(row.connection_id,row.sha256);oldHashes.set(key,[...(oldHashes.get(key)||[]),row.talent_record_id]);
  }
  const modernMatches = new Map<string, Array<{id:string;candidateId:string;name:string;reasons:string[]}>>();
  const addIndex = (index:Map<string,Set<string>>,key:string,id:string) => {if (!key) return; const values=index.get(key) || new Set<string>(); values.add(id); index.set(key,values);};
  const legacyEmails=new Map<string,Set<string>>(), legacyPhones=new Map<string,Set<string>>();
  for (const row of legacy) {try {const data=JSON.parse(row.payload) as Record<string,unknown>; for (const value of [data.candidateEmail,data.email]) if (typeof value==='string') addIndex(legacyEmails,value.trim().toLowerCase(),row.id); for (const value of [data.candidatePhone,data.phone]) if (typeof value==='string') addIndex(legacyPhones,normalizedMailPhone(value),row.id);} catch { /* 旧版 JSON 无效时无法提供联系方式线索。 */ }}
  const candidateEmails=new Map<string,Set<string>>(),candidatePhones=new Map<string,Set<string>>(),candidateHashes=new Map<string,Set<string>>();
  const candidateById=new Map(candidates.map(c=>[c.id,c]));
  for (const candidate of candidates) {addIndex(candidateEmails,candidate.email.trim().toLowerCase(),candidate.id);addIndex(candidatePhones,normalizedMailPhone(candidate.phone),candidate.id);}
  for (const hash of hashes) addIndex(candidateHashes,hash.sha256,hash.entity_id);
  const inboxRows = rawRows.map(item => {
    if ((!reviewCompany && item.mailbox_owner_username.toLowerCase() !== scope.actorUsername.toLowerCase()) || ["approved","merged","deleted"].includes(item.status)) return item;
    const email=item.candidate_email.trim().toLowerCase(), phone=normalizedMailPhone(item.candidate_phone);
    const ids = new Set([...(legacyEmails.get(email)||[]),...(legacyPhones.get(phone)||[]),...(oldHashes.get(hashKey(item.connection_id,item.sha256))||[])]);
    const emailIds=candidateEmails.get(email) || new Set<string>(),phoneIds=candidatePhones.get(phone) || new Set<string>(),hashIds=candidateHashes.get(item.sha256) || new Set<string>();
    const matchedIds=new Set([...emailIds,...phoneIds,...hashIds]);
    modernMatches.set(item.id,[...matchedIds].flatMap(id=>{const c=candidateById.get(id);if(!c)return []; const reasons=[...(emailIds.has(id)?['邮箱一致']:[]),...(phoneIds.has(id)?['电话一致']:[]),...(hashIds.has(id)?['简历文件哈希一致']:[])];return [{id:c.legacy_id||'candidate:'+c.id,candidateId:c.id,name:c.name||'未命名候选人',reasons}];}));
    return {...item,duplicate_talent_ids:JSON.stringify([...ids])};
  });
  const analyses = !indexOnly && inboxRows.length ? (await db.prepare(`WITH inboxes AS (SELECT i.id FROM recruitment_mail_inbox i
    JOIN recruitment_mail_connections c ON c.account_group_id=i.account_group_id AND c.id=i.connection_id
    WHERE ${read.sql} AND i.status<>'deleted' AND i.id IN (SELECT value FROM json_each(?))), ${mailReportRows}
    SELECT m.*,row_number() OVER(PARTITION BY m.inbox_id,m.job_id ORDER BY m.created_at,m.id) version FROM mail_results m
    ORDER BY m.created_at DESC,m.id DESC`).bind(...read.bindings,JSON.stringify(inboxRows.map(item=>item.id)))
    .all<{id:string;inbox_id:string;job_title:string;model:string;created_at:string;analysis_payload:string;version:number}>()).results : [];
  const latestAnalysis = new Map<string, FitAnalysis>();
  const history = new Map<string, MailAnalysisVersion[]>();
  for (const row of analyses) {
    let saved: Record<string,unknown>;
    try { saved=JSON.parse(row.analysis_payload); } catch { continue; }
    if(!saved || typeof saved!=='object' || Array.isArray(saved))continue;
    if(!latestAnalysis.has(row.inbox_id))latestAnalysis.set(row.inbox_id,saved as FitAnalysis);
    const versions=history.get(row.inbox_id) ?? [];
    versions.push({...mailAnalysisReport(saved),id:row.id,jobTitle:row.job_title,generatedAt:row.created_at,model:row.model,version:row.version});
    history.set(row.inbox_id,versions);
  }
  const talentIds = [...new Set(inboxRows.flatMap(item => [item.talent_record_id, ...jsonArray(item.duplicate_talent_ids)]).filter(Boolean))];
  const people = talentIds.length ? await db.prepare(`SELECT l.id,l.title,l.username,l.payload, m.target_id AS candidate_id FROM recruitment_library_records l
    LEFT JOIN recruitment_legacy_id_map m ON m.account_group_id=l.account_group_id AND m.legacy_type='talent' AND m.legacy_id=l.id AND m.target_type='candidate'
    WHERE l.account_group_id=? AND l.id IN (SELECT value FROM json_each(?)) AND (?=1 OR lower(l.username)=lower(?))`)
    .bind(group, JSON.stringify(talentIds), read.overview ? 1 : 0, scope.actorUsername).all<{id:string;title:string;username:string;payload:string;candidate_id:string|null}>() : {results:[]};
  const peopleById = new Map((people.results || []).map(person => [person.id,person]));
  const linkedCandidate = (key:string) => key.startsWith("candidate:") ? candidateById.get(key.slice(10))?.id : peopleById.get(key)?.candidate_id;
  const isImported = (item: InboxRow) => item.status === "approved" || item.status === "merged";
  const applicationCandidateIds = [...new Set(inboxRows
    .filter(item => isImported(item) && (unlinked || pendingAutomaticPosition(item)))
    .map(item => linkedCandidate(item.talent_record_id)).filter(Boolean))];
  const [applicationMaps, applicationPairs] = await Promise.all([
    talentIds.length ? db.prepare(`SELECT m.legacy_id,m.target_id,(a.deleted_at = '' AND a.status <> 'deleted') AS has_application
      FROM recruitment_legacy_id_map m JOIN recruitment_applications a ON a.account_group_id=m.account_group_id AND a.id=m.target_id
      WHERE m.account_group_id = ? AND m.legacy_type='talent_job' AND m.target_type='application'`)
      .bind(group).all<{legacy_id:string;target_id:string;has_application:number}>() : {results:[]},
    applicationCandidateIds.length ? db.prepare(`SELECT a.candidate_id,l.position_id FROM recruitment_applications a
      JOIN recruitment_position_requisitions l ON l.account_group_id=a.account_group_id AND l.requisition_id=a.requisition_id
      WHERE a.account_group_id = ? AND a.deleted_at = '' AND a.status <> 'deleted'
        AND a.candidate_id IN (SELECT value FROM json_each(?))`)
      .bind(group, JSON.stringify(applicationCandidateIds)).all<{candidate_id:string;position_id:string}>() : {results:[]},
  ]);
  const appsByLegacy = new Map(applicationMaps.results.map(entry => [entry.legacy_id,entry.target_id]));
  const applicationLegacyKeys = new Set(applicationMaps.results.filter(entry => entry.has_application).map(entry => entry.legacy_id));
  const applicationPairKeys = new Set(applicationPairs.results.map(row => row.candidate_id + "\0" + row.position_id));
  const hasApplication = (item:InboxRow, jobId:string) => applicationLegacyKeys.has(`${item.talent_record_id}:${jobId}`)
    || applicationPairKeys.has((linkedCandidate(item.talent_record_id) || "") + "\0" + jobId);

  const visibleRows = inboxRows.map(item => {
    if (!pendingAutomaticPosition(item)) return { ...item, automaticPositionAvailable: false };
    if (isImported(item) && !item.talent_record_id)
      return { ...item, automaticPositionAvailable:false, job_reason:"这份已入库简历缺少原人才档案，请核对档案关联。" };
    const match = assessStoredMailPosition(positions, item.subject, item.file_name, item.job_reason, jsonArray(item.suggested_job_ids));
    const suggested = match.position ? [match.position.id, ...jsonArray(item.suggested_job_ids)] : jsonArray(item.suggested_job_ids);
    const own = item.mailbox_owner_username.toLowerCase() === scope.actorUsername.toLowerCase();
    return { ...item, suggested_job_ids: JSON.stringify([...new Set(suggested)]),
      job_reason: match.position && !own && !reviewCompany ? match.reason + "。由来源账号打开收件箱或同步时关联。" : match.reason,
      automaticPositionAvailable: !!match.position && own && (!isImported(item) || !hasApplication(item, match.position.id)) };
  });
  const activePositionIds = new Set(positions.filter(position => position.status === "active").map(position => position.id));
  const rowsForView = unlinked ? visibleRows.flatMap(item => {
    const linkedJobIds = jsonArray(item.linked_job_ids);
    if (linkedJobIds.some(jobId => hasApplication(item, jobId))) return [];
    const clues = [...new Set([...jsonArray(item.suggested_job_ids), ...linkedJobIds, ...suggestions(item.subject + " " + item.file_name)])];
    const missing = clues.filter(jobId => activePositionIds.has(jobId) && !hasApplication(item, jobId));
    return missing.length ? [{...item, suggested_job_ids: JSON.stringify(missing)}] : [];
  }) : visibleRows;
  return {
    connection: publicConnection(connection),
    readScope: read.overview ? 'enterprise' as const : 'own' as const,
    inbox: rowsForView.map((item) => ({...publicInbox(item, latestAnalysis.get(item.id) ?? null),
      automaticPositionAvailable: item.automaticPositionAvailable,
      candidateId: linkedCandidate(item.talent_record_id) || undefined,
      applicationId: jsonArray(item.linked_job_ids).length === 1 ? appsByLegacy.get(`${item.talent_record_id}:${jsonArray(item.linked_job_ids)[0]}`) : undefined,
      duplicateMatches: combineMailMatches([...jsonArray(item.duplicate_talent_ids).flatMap(id => { const person = peopleById.get(id); return person ? [{id:person.id,name:person.title,reasons:legacyMailMatchReasons(person.payload,item),candidateId:person.candidate_id || undefined}] : []; }), ...(modernMatches.get(item.id) || [])]),
      ...(indexOnly ? {detailDeferred:true} : {}),
      analysisHistory:indexOnly ? undefined : history.get(item.id) ?? [],
      mailboxOwnerUsername:item.mailbox_owner_username,
      canRemoveOriginal:item.mailbox_owner_username.toLowerCase()===scope.actorUsername.toLowerCase(),
      canManage:reviewCompany || item.mailbox_owner_username.toLowerCase()===scope.actorUsername.toLowerCase()})),
    runs: (runs.results ?? []).map(publicRun),
  };
}

export async function getRecruitmentMailFile(id: string, username: string, context?: TenantScope | null) {
  const db = getD1();
  if (!db) return null;

  const scope = await mailAccess(db, username, context);
  const group = scope.accountGroupId;
  await initialize(db);
  const read = mailInboxReadPredicate(scope);
  const row = await db.prepare(`SELECT i.id,i.file_name,i.content_type,i.object_key FROM recruitment_mail_inbox i
    JOIN recruitment_mail_connections c ON c.account_group_id=i.account_group_id AND c.id=i.connection_id
    WHERE ${read.sql} AND i.id=?`).bind(...read.bindings,id).first<{ id: string; file_name: string; content_type: string; object_key: string }>();
  return row?.object_key && storedObjectBelongsToGroup(group, row.object_key) ? row : null;
}
