import type { TenantScope } from "../../accountGroupTypes";
import {
  mailAccess,
  mailConnectionCheck,
  commitMailChange,
  validateInteractiveMailAuthorization,
  validateBackgroundMailAuthorization,
} from "../mailTenancy";
import { buildBodyResumeAttachment, containsResumeKeyword, isRecruitmentPlatformBodyResume } from "../mailFilter";
import { mailIntentConflict } from "../mailPositionIntent";
import { mailHtmlText } from "../../../lib/recruitment/mailBodyText";
import { DomainError } from "../../../lib/server/httpErrors";
import { decryptSecret, ownConnection, refreshAccessToken } from "./oauth";
import { decodeMailBody, resumeAttachment, importAttachment, importImapAttachment } from "./parser";
import { mailPositionBatchSize, reconcileRecruitmentMailPositions } from "./positions";
import { getD1, initialize, clip, feishuJson, record, list } from "./shared";
import type { ConnectionRow, FeishuAttachment } from "./types";

// feishuImap 依赖 Workers 专属的 cloudflare:sockets，仅在同步或测试连接时动态加载。
type OpenFeishuImapMailbox = typeof import("../../feishuImap").openFeishuImapMailbox;

async function syncImapConnection(row: ConnectionRow, triggerType: "manual" | "scheduled", actorUsername: string, context?: TenantScope | null) {
  const db = getD1();
  if (!db) throw new Error("招聘邮箱存储暂不可用。");

  const scope = await mailAccess(db, actorUsername, context);
  const group = scope.accountGroupId;
  await initialize(db);
  const runId = `RMR-${crypto.randomUUID()}`;
  const startedAt = new Date().toISOString();
  await (await commitMailChange(db, scope, "syncImapConnection", runId, [db.prepare("INSERT INTO recruitment_mail_runs (account_group_id,id, connection_id, trigger_type, status, actor_username, started_at) VALUES (?1,?2, ?3, ?4, 'running', ?5, ?6)").bind(group,runId, row.id, triggerType, actorUsername, startedAt)], [mailConnectionCheck(db, scope, row)]))[0];
  let scanned = 0;
  let imported = 0;
  let skipped = 0;
  const errors: string[] = [];
  let mailbox: Awaited<ReturnType<OpenFeishuImapMailbox>> | null = null;
  try {
    mailbox = await (await import("../../feishuImap")).openFeishuImapMailbox({ email: row.app_id, appPassword: await decryptSecret(row.app_secret_cipher), folder: row.folder_id || "INBOX" });
    const validity=mailbox.uidValidity||row.imap_validity;
    const cursor=validity===row.imap_validity?row.imap_cursor:"";
    const uids = await mailbox.listRecentUids(10,cursor);
    if (!cursor) {
      // 先保存初始拉取窗口，防止新到邮件把处理失败的邮件挤出窗口。
      const firstUid = uids.find(uid => /^\d+$/.test(uid));
      const boundary = firstUid ? String(Math.max(0, Number(firstUid) - 1)) : "0";
      await db.prepare("UPDATE recruitment_mail_connections SET imap_cursor=?,imap_validity=? WHERE account_group_id=? AND id=? AND sync_lease_token=?")
        .bind(boundary,validity,group,row.id,row.sync_lease_token).run();
    }
    const deadline=Date.now()+90000;
    for (const uid of uids) {
      if(Date.now()>deadline)break;
      if(!(await db.prepare("SELECT 1 FROM recruitment_mail_connections WHERE account_group_id=? AND id=? AND sync_lease_token=? AND status='connected'").bind(group,row.id,row.sync_lease_token).first()))throw new Error("邮箱连接已变更，本次同步停止。");
      const previousErrors=errors.length;
      let oversized = false;
      scanned += 1;
      try {
        const message = await mailbox.fetchMessage(uid);
        if(validity)message.uid=`${validity}:${uid}`;
        const matchesKeyword = message.hasResumeKeyword
          ?? containsResumeKeyword(message.subject, message.bodyText, ...message.attachments.map(attachment => attachment.filename));
        const platformBodyResume = isRecruitmentPlatformBodyResume(message);
        const attachments = message.attachments.length
          ? (matchesKeyword || platformBodyResume ? message.attachments : [])
          : (platformBodyResume ? [buildBodyResumeAttachment(message.uid, message.subject, message.bodyText)] : []);
        if (!attachments.length) { skipped += 1; }
        for (const attachment of attachments) {
          try {
            const result = await importImapAttachment(db, row, message, attachment, scope);
            if (result === "imported") imported += 1;
            else skipped += 1;
          } catch (error) {
            errors.push(error instanceof Error ? error.message : `${attachment.filename} 导入失败。`);
          }
        }
      } catch (error) {
        errors.push(error instanceof Error ? error.message : `邮件 ${uid} 读取失败。`);
        oversized = error instanceof Error && "code" in error && error.code === "IMAP_MESSAGE_TOO_LARGE";
        if (oversized) skipped += 1;
      }
      // 当前邮件尚未处理完时保留游标，下次同步继续处理剩余附件。
      if(errors.length>previousErrors && !oversized)break;
      await db.prepare("UPDATE recruitment_mail_connections SET imap_cursor=?,imap_validity=? WHERE account_group_id=? AND id=? AND sync_lease_token=?").bind(uid,validity,group,row.id,row.sync_lease_token).run();
      await db.prepare("UPDATE recruitment_mail_runs SET scanned_count=?,imported_count=?,skipped_count=? WHERE account_group_id=? AND id=?").bind(scanned,imported,skipped,group,runId).run();
    }
    await mailbox.close();
    mailbox = null;
    const finishedAt = new Date().toISOString();
    const status = errors.length ? (imported ? "partial" : "failed") : "succeeded";
    await commitMailChange(db, scope, "syncImapConnection", runId, [
      db.prepare("UPDATE recruitment_mail_runs SET status=?2, scanned_count=?3, imported_count=?4, skipped_count=?5, error_message=?6, finished_at=?7 WHERE recruitment_mail_runs.account_group_id=?1 AND ( id=?8) ").bind(group,status, scanned, imported, skipped, errors.slice(0, 8).join("；").slice(0, 2_000), finishedAt, runId),
      db.prepare("UPDATE recruitment_mail_connections SET last_sync_at=?2, last_error=?3, status=CASE WHEN status='disconnected' THEN status ELSE 'connected' END, updated_at=?4 WHERE recruitment_mail_connections.account_group_id=?1 AND ( id=?5) ").bind(group,finishedAt, errors.slice(0, 4).join("；").slice(0, 1_000), finishedAt, row.id),
    ], [mailConnectionCheck(db, scope, row)]);
    return { runId, status, scannedCount: scanned, importedCount: imported, skippedCount: skipped, errors };
  } catch (error) {
    if (mailbox) await mailbox.close().catch(() => undefined);
    const message = error instanceof Error ? error.message : "飞书邮箱同步失败。";
    const finishedAt = new Date().toISOString();
    await commitMailChange(db, scope, "syncImapConnection", runId, [
      db.prepare("UPDATE recruitment_mail_runs SET status='failed', scanned_count=?2, imported_count=?3, skipped_count=?4, error_message=?5, finished_at=?6 WHERE recruitment_mail_runs.account_group_id=?1 AND ( id=?7) ").bind(group,scanned, imported, skipped, message.slice(0, 2_000), finishedAt, runId),
      db.prepare("UPDATE recruitment_mail_connections SET last_error=?2, updated_at=?3 WHERE recruitment_mail_connections.account_group_id=?1 AND ( id=?4) ").bind(group,message.slice(0, 1_000), finishedAt, row.id),
    ], [mailConnectionCheck(db, scope, row)]);
    throw error;
  }
}

async function syncOauthConnection(row: ConnectionRow, triggerType: "manual" | "scheduled", actorUsername: string, context?: TenantScope | null) {
  const db = getD1();
  if (!db) throw new Error("招聘邮箱存储暂不可用。");

  const scope = await mailAccess(db, actorUsername, context);
  const group = scope.accountGroupId;
  await initialize(db);
  const runId = `RMR-${crypto.randomUUID()}`;
  const startedAt = new Date().toISOString();
  await (await commitMailChange(db, scope, "syncOauthConnection", runId, [db.prepare("INSERT INTO recruitment_mail_runs (account_group_id,id, connection_id, trigger_type, status, actor_username, started_at) VALUES (?1,?2, ?3, ?4, 'running', ?5, ?6)").bind(group,runId, row.id, triggerType, actorUsername, startedAt)], [mailConnectionCheck(db, scope, row)]))[0];
  let scanned = 0;
  let imported = 0;
  let skipped = 0;
  const errors: string[] = [];
  try {
    const accessToken = await refreshAccessToken(row, scope);
    let pageToken = "";
    for (let page = 0; page < 3; page += 1) {
      const url = new URL(`https://open.feishu.cn/open-apis/mail/v1/user_mailboxes/${encodeURIComponent(row.mailbox_id)}/messages`);
      url.searchParams.set("folder_id", row.folder_id || "INBOX");
      url.searchParams.set("page_size", "20");
      if (pageToken) url.searchParams.set("page_token", pageToken);
      const pageData = await feishuJson(url.toString(), accessToken);
      const messageItems = list(pageData.items || pageData.messages);
      for (const rawSummary of messageItems) {
        const summary = record(rawSummary);
        const messageId = typeof rawSummary === "string" ? clip(rawSummary, 800) : clip(summary.message_id, 800);
        if (!messageId) continue;
        scanned += 1;
        try {
          const detailData = await feishuJson(`https://open.feishu.cn/open-apis/mail/v1/user_mailboxes/${encodeURIComponent(row.mailbox_id)}/messages/${encodeURIComponent(messageId)}`, accessToken);
          const message = record(detailData.message || detailData);
          const physicalAttachments = list(message.attachments).map(resumeAttachment).filter((item): item is FeishuAttachment => Boolean(item));
          const subject = clip(message.subject, 600);
          const from = record(message.head_from);
          const plainBody = decodeMailBody(message.body_plain_text, Infinity);
          const htmlBody = decodeMailBody(message.body_html, Infinity);
          const bodyText = plainBody || mailHtmlText(htmlBody);
          const matchesKeyword = containsResumeKeyword(message.subject, plainBody, htmlBody, ...physicalAttachments.map(attachment => attachment.filename));
          const platformBodyResume = isRecruitmentPlatformBodyResume({
            senderName: clip(from.name, 240), senderEmail: clip(from.mail_address, 320), subject, bodyText,
          });
          const attachments = physicalAttachments.length
            ? (matchesKeyword || platformBodyResume ? physicalAttachments : [])
            : (platformBodyResume ? [buildBodyResumeAttachment(messageId, subject, bodyText)] : []);
          if (!attachments.length) {
            skipped += 1;
            continue;
          }
          for (const attachment of attachments) {
            try {
              const result = await importAttachment(db, row, accessToken, messageId, message, attachment, scope);
              if (result === "imported") imported += 1;
              else skipped += 1;
            } catch (error) {
              errors.push(error instanceof Error ? error.message : `${attachment.filename} 导入失败。`);
            }
          }
        } catch (error) {
          errors.push(error instanceof Error ? error.message : "邮件详情读取失败。");
        }
      }
      pageToken = clip(pageData.page_token, 2_000);
      if (!pageData.has_more || !pageToken) break;
    }
    const finishedAt = new Date().toISOString();
    const status = errors.length ? (imported ? "partial" : "failed") : "succeeded";
    await commitMailChange(db, scope, "syncOauthConnection", runId, [
      db.prepare("UPDATE recruitment_mail_runs SET status=?2, scanned_count=?3, imported_count=?4, skipped_count=?5, error_message=?6, finished_at=?7 WHERE recruitment_mail_runs.account_group_id=?1 AND ( id=?8) ").bind(group,status, scanned, imported, skipped, errors.slice(0, 8).join("；").slice(0, 2_000), finishedAt, runId),
      db.prepare("UPDATE recruitment_mail_connections SET last_sync_at=?2, last_error=?3, status=CASE WHEN status='disconnected' THEN status ELSE 'connected' END, updated_at=?4 WHERE recruitment_mail_connections.account_group_id=?1 AND ( id=?5) ").bind(group,finishedAt, errors.slice(0, 4).join("；").slice(0, 1_000), finishedAt, row.id),
    ], [mailConnectionCheck(db, scope, row)]);
    return { runId, status, scannedCount: scanned, importedCount: imported, skippedCount: skipped, errors };
  } catch (error) {
    const message = error instanceof Error ? error.message : "飞书邮箱同步失败。";
    const finishedAt = new Date().toISOString();
    await commitMailChange(db, scope, "syncOauthConnection", runId, [
      db.prepare("UPDATE recruitment_mail_runs SET status='failed', scanned_count=?2, imported_count=?3, skipped_count=?4, error_message=?5, finished_at=?6 WHERE recruitment_mail_runs.account_group_id=?1 AND ( id=?7) ").bind(group,scanned, imported, skipped, message.slice(0, 2_000), finishedAt, runId),
      db.prepare("UPDATE recruitment_mail_connections SET last_error=?2, updated_at=?3 WHERE recruitment_mail_connections.account_group_id=?1 AND ( id=?4) ").bind(group,message.slice(0, 1_000), finishedAt, row.id),
    ], [mailConnectionCheck(db, scope, row)]);
    throw error;
  }
}

async function reconcileAfterMailboxSync(db: D1Database, scope: TenantScope, row: ConnectionRow) {
  const from = ` FROM recruitment_mail_inbox WHERE account_group_id=?1 AND connection_id=?2 AND status IN ('approved','merged')
    AND coalesce(nullif(job_decision,''),'pending')='pending' AND talent_record_id<>'' AND job_reason<>?3
    AND CASE WHEN json_valid(linked_job_ids) THEN json_type(linked_job_ids)='array' AND json_array_length(linked_job_ids)=0 ELSE 0 END`;
  const args = [scope.accountGroupId,row.id,mailIntentConflict];
  const counts = await db.prepare("SELECT count(*) AS total,(SELECT count(*) FROM recruitment_mail_runs WHERE account_group_id=?1 AND connection_id=?2 AND finished_at<>'') AS runs" + from)
    .bind(...args).first<{total:number;runs:number}>();
  if (!counts?.total) return 0;
  // 轮转扫描邮箱，避免一页暂停或匹配不明的岗位阻塞其余归档。
  const offset = (Math.max(0,counts.runs-1) % Math.ceil(counts.total / mailPositionBatchSize)) * mailPositionBatchSize;
  const rows = await db.prepare("SELECT id" + from + " ORDER BY id LIMIT ?4 OFFSET ?5").bind(...args,mailPositionBatchSize,offset).all<{id:string}>();
  if (!rows.results?.length) return 0;
  return (await reconcileRecruitmentMailPositions(scope.actorUsername,rows.results.map(item=>item.id),scope,row)).linked;
}

async function syncConnection(row: ConnectionRow, triggerType: "manual" | "scheduled", actorUsername: string, context?: TenantScope | null, schedule?: (task:Promise<unknown>)=>void) {
  const db=getD1();if(!db)throw new Error("招聘邮箱存储暂不可用。");
  const token=crypto.randomUUID(),now=new Date().toISOString();
  const claim=await db.prepare("UPDATE recruitment_mail_connections SET sync_lease_token=?,sync_lease_until=? WHERE account_group_id=? AND id=? AND status='connected' AND (sync_lease_until='' OR sync_lease_until<?) RETURNING id").bind(token,new Date(Date.now()+180000).toISOString(),row.account_group_id,row.id,now).first();
  if(!claim)return {status:"running",importedCount:0,skippedCount:0};
  row.sync_lease_token=token;
  await db.prepare("UPDATE recruitment_mail_runs SET status='failed',finished_at=?,error_message='上次同步已中断，请重新同步。' WHERE account_group_id=? AND connection_id=? AND status='running'").bind(now,row.account_group_id,row.id).run();
  const run=async()=>{
    try{
      const sync = row.provider === "feishu_imap" ? await syncImapConnection(row, triggerType, actorUsername, context) : await syncOauthConnection(row, triggerType, actorUsername, context);
      const scope = await mailAccess(db,actorUsername,context);
      try {
        const historicalLinks = await reconcileAfterMailboxSync(db,scope,row);
        return {...sync,historicalLinks};
      } catch (error) {
        if (error instanceof DomainError && (error.status === 401 || error.status === 403)) throw error;
        const errors = [...sync.errors, "历史岗位关联暂未完成，可在收件箱继续办理。"];
        await commitMailChange(db,scope,"mail_position_reconcile_deferred",sync.runId,[db.prepare("UPDATE recruitment_mail_runs SET status='partial',error_message=? WHERE account_group_id=? AND connection_id=? AND id=?")
          .bind(errors.join("；").slice(0,2000),scope.accountGroupId,row.id,sync.runId)],[mailConnectionCheck(db,scope,row)]);
        return {...sync,status:"partial",errors};
      }
    }finally{await db.prepare("UPDATE recruitment_mail_connections SET sync_lease_token='',sync_lease_until='' WHERE account_group_id=? AND id=? AND sync_lease_token=?").bind(row.account_group_id,row.id,token).run();}
  };
  if(schedule){schedule(run().catch(()=>undefined));return {status:"accepted",importedCount:0,skippedCount:0};}
  return run();
}

export async function syncFeishuRecruitmentMail(username: string, context?: TenantScope | null, schedule?: (task:Promise<unknown>)=>void) {
  const db = getD1();
  if (!db) throw new Error("招聘邮箱存储暂不可用。");

  const scope = await mailAccess(db, username, context);
  await initialize(db);
  const row=await ownConnection(db,scope);
  if (row?.status!=="connected") throw new Error("请先连接飞书邮箱。");
  await validateInteractiveMailAuthorization(db,scope,row);
  return syncConnection(row, "manual", username, scope,schedule);
}

export async function syncAllFeishuRecruitmentMail() {
  const db = getD1();
  if (!db) return [];
  await initialize(db);
  // 系统发现阶段只读取标识和此前记录的授权范围。
  const result = await db.prepare(`SELECT c.id,c.account_group_id,c.owner_username,c.execution_scope,u.id AS owner_user_id
    FROM recruitment_mail_connections c LEFT JOIN forge_users u ON lower(u.username)=lower(c.owner_username)
    WHERE c.status='connected' ORDER BY c.last_sync_at,c.id`).all<Pick<ConnectionRow,"id" | "account_group_id" | "owner_username" | "execution_scope"> & {owner_user_id:string|null}>();
  const outputs: unknown[] = [];
  for (const candidate of result.results || []) {
    try {
      const scope = await validateBackgroundMailAuthorization(db,candidate);
      const row = await db.prepare("SELECT * FROM recruitment_mail_connections WHERE account_group_id=? AND id=? AND lower(owner_username)=lower(?) AND status='connected' AND execution_scope=?")
        .bind(scope.accountGroupId, candidate.id, scope.actorUsername, candidate.execution_scope).first<ConnectionRow>();
      if (!row) continue;
      outputs.push(await syncConnection(row, "scheduled", scope.actorUsername, scope));
    } catch (error) {
      if (error instanceof DomainError) {
        outputs.push({status:"failed",id:candidate.id,code:error.code,httpStatus:error.status,error:error.publicMessage});
      } else {
        outputs.push({status:"failed",id:candidate.id,error:"飞书邮箱同步失败，请查看同步记录。"});
      }
    }
  }
  return outputs;
}
