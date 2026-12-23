import type { TenantScope } from "../accountGroupTypes";
import type { FeishuCardContent } from "../../lib/server/feishuClient";
import {
  OFFER_APPROVAL_SOURCE,
  OFFER_REVISION_SOURCE,
  OFFER_SEND_SOURCE,
} from "../../lib/operations/workItemPolicy";
import { prepareTenantUserSummaryInvalidation } from "../userSummaryInvalidation";

export type OfferDeliveryNoticeEvent = "submitted" | "approved" | "rejected";

export type OfferDeliveryReminder = {
  id: string;
  event: OfferDeliveryNoticeEvent;
  title: string;
  detail: string;
  statusLabel: string;
  href: string;
  dueAt: string;
};

export const OFFER_DELIVERY_MESSAGE_KIND = "offer-delivery";

const CST_TIME_FORMAT = new Intl.DateTimeFormat("zh-CN", {
  timeZone: "Asia/Shanghai",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

export function buildOfferDeliveryPath(applicationId: string, offerId: string, offerVersion: number): string {
  return `/recruitment?view=offers&applicationId=${encodeURIComponent(applicationId)}&offerId=${encodeURIComponent(offerId)}&offerVersion=${encodeURIComponent(String(offerVersion))}`;
}

function formatCstTime(iso: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return iso;
  return CST_TIME_FORMAT.format(new Date(ms));
}

function activePlatformOwners(db: D1Database) {
  return db
    .prepare(
      `SELECT id, username FROM forge_users
       WHERE platform_role='platform_owner' AND status='active'
         AND NOT EXISTS (SELECT 1 FROM forge_credential_reset_requirements r
           WHERE r.user_id=forge_users.id AND r.resolved_at='')`,
    )
    .all<{ id: string; username: string }>();
}

function buildMessageContent(input: {
  event: OfferDeliveryNoticeEvent;
  candidateName: string;
  positionTitle: string;
  companyName: string;
  expiresAt: string;
  comment: string;
}): string {
  const subject = [input.candidateName, [input.positionTitle, input.companyName].filter(Boolean).join(" · ")]
    .filter(Boolean)
    .join("（") + (input.positionTitle || input.companyName ? "）" : "");
  const note = input.comment.trim();
  if (input.event === "submitted") {
    return `提交录用通知书审批：${subject}，回复截止 ${formatCstTime(input.expiresAt)}，请核对并审批。`;
  }
  if (input.event === "approved") {
    return `录用通知书已批准：${subject}，请尽快核对并发送本版本。${note ? `\n审批意见：${note}` : ""}`;
  }
  return `录用通知书已退回：${subject}，请查看审批意见并修改后重新提交。${note ? `\n审批意见：${note}` : ""}`;
}

/** 为 Offer 提交/批准/退回准备站内消息与摘要失效语句；飞书提醒由 forge_messages 的既有触发器自动入队，绝不重复写入。 */
export async function prepareOfferDeliveryNotificationStatements(
  db: D1Database,
  scope: TenantScope,
  input: {
    event: OfferDeliveryNoticeEvent;
    offerId: string;
    offerVersion: number;
    applicationId: string;
    candidateName: string;
    positionTitle: string;
    companyName: string;
    expiresAt: string;
    issuerUsername: string;
    comment?: string;
    at: string;
  },
): Promise<{ messageStatements: D1PreparedStatement[]; invalidation: D1PreparedStatement }> {
  const owners = (await activePlatformOwners(db)).results ?? [];
  const ownerUsernames = owners.map((row) => row.username);
  const directUsernames = new Set<string>([scope.actorUsername, input.issuerUsername, ...ownerUsernames]);
  const recipients: string[] = [];

  if (input.event === "submitted") {
    for (const username of ownerUsernames) {
      if (username.toLowerCase() !== scope.actorUsername.toLowerCase()) recipients.push(username);
    }
  } else if (input.issuerUsername && input.issuerUsername.toLowerCase() !== scope.actorUsername.toLowerCase()) {
    const activeIssuer = await db
      .prepare(
        `SELECT u.username FROM forge_users u
         LEFT JOIN account_group_memberships m
           ON m.account_group_id=? AND m.user_id=u.id AND m.status='active'
         WHERE lower(u.username)=lower(?) AND u.status='active'
           AND (u.platform_role='platform_owner' OR (m.user_id IS NOT NULL AND m.role<>'visitor'))
           AND NOT EXISTS (SELECT 1 FROM forge_credential_reset_requirements r
             WHERE r.user_id=u.id AND r.resolved_at='')
         LIMIT 1`,
      )
      .bind(scope.accountGroupId, input.issuerUsername)
      .first<{ username: string }>();
    if (activeIssuer) recipients.push(activeIssuer.username);
  }

  const sourcePath = buildOfferDeliveryPath(input.applicationId, input.offerId, input.offerVersion);
  const content = buildMessageContent({
    event: input.event,
    candidateName: input.candidateName,
    positionTitle: input.positionTitle,
    companyName: input.companyName,
    expiresAt: input.expiresAt,
    comment: input.comment ?? "",
  });
  const metadata = JSON.stringify({
    kind: OFFER_DELIVERY_MESSAGE_KIND,
    event: input.event,
    offerId: input.offerId,
    offerVersion: String(input.offerVersion),
    applicationId: input.applicationId,
    candidateName: input.candidateName,
    positionTitle: input.positionTitle,
    companyName: input.companyName,
    expiresAt: input.expiresAt,
    sourcePath,
  });

  const messageStatements = recipients.map((recipientUsername) =>
    db
      .prepare(
        `INSERT INTO forge_messages (
          account_group_id, id, sender_username, recipient_username, content,
          message_type, reference_id, metadata, created_at, read_at,
          sender_deleted, recipient_deleted
        ) VALUES (?, ?, ?, ?, ?, 'text', ?, ?, ?, '', 0, 0)`,
      )
      .bind(
        scope.accountGroupId,
        crypto.randomUUID(),
        scope.actorUsername,
        recipientUsername,
        content,
        input.offerId,
        metadata,
        input.at,
      ),
  );

  const invalidation = prepareTenantUserSummaryInvalidation(db, scope, {
    directUsernames: [...directUsernames],
  });
  return { messageStatements, invalidation };
}

export async function prepareOfferSummaryInvalidation(
  db: D1Database,
  scope: TenantScope,
  issuerUsername?: string,
): Promise<D1PreparedStatement> {
  const owners = (await activePlatformOwners(db)).results ?? [];
  return prepareTenantUserSummaryInvalidation(db, scope, {
    directUsernames: [scope.actorUsername, ...(issuerUsername ? [issuerUsername] : []), ...owners.map((row) => row.username)],
  });
}

const syncAppVersionSql = `o.application_version + (
  SELECT COUNT(*) FROM recruitment_stage_events se
  WHERE se.account_group_id=o.account_group_id AND se.application_id=o.application_id
    AND se.idempotency_key IN ('native-offer:'||o.id||':offer','native-offer:'||o.id||':accepted')
)`;

const latestOfferFromSql = `FROM recruitment_offer_deliveries o
  JOIN recruitment_applications app
    ON app.account_group_id=o.account_group_id AND app.id=o.application_id AND app.deleted_at=''
  JOIN recruitment_candidates c
    ON c.account_group_id=app.account_group_id AND c.id=app.candidate_id AND c.deleted_at=''
  JOIN recruitment_requisitions r
    ON r.account_group_id=app.account_group_id AND r.id=app.requisition_id AND r.deleted_at=''
  LEFT JOIN forge_users issuer
    ON issuer.id=o.issuer_user_id`;

const latestOfferWhereSql = `o.id=(
    SELECT v.id FROM recruitment_offer_deliveries v
    WHERE v.account_group_id=o.account_group_id AND v.application_id=o.application_id
    ORDER BY v.created_at DESC, v.rowid DESC LIMIT 1
  )`;

const validSnapshotSql = `app.version=(${syncAppVersionSql}) AND o.candidate_id=app.candidate_id AND o.candidate_version=c.version AND o.expires_at>strftime('%Y-%m-%dT%H:%M:%fZ','now')`;

/** 供 userSummaries 使用：站点负责人待审批的新版原生录用通知书数量。 */
export const pendingNativeOfferApprovalCountSql = `SELECT count(*) ${latestOfferFromSql}
  WHERE ${latestOfferWhereSql}
  AND o.account_group_id=u.account_group_id
  AND EXISTS(SELECT 1 FROM forge_users po WHERE po.id=u.id AND po.platform_role='platform_owner' AND po.status='active')
  AND o.status='pending_owner' AND ${validSnapshotSql}`;

/** 供 userSummaries 使用：制单人待发送（已批准）或待修改（已退回）的新版原生录用通知书数量。 */
export const pendingNativeOfferIssuerCountSql = `SELECT count(*) ${latestOfferFromSql}
  WHERE ${latestOfferWhereSql}
  AND o.account_group_id=u.account_group_id
  AND lower(o.issuer_username)=lower(u.username)
  AND app.status='active'
  AND ((o.status='approved' AND ${validSnapshotSql}) OR o.status='rejected')`;

/** 实时投影 Offer 审批/发送/退回待办至「今日聚焦」与「待办中心」，零 schema 变更且状态变更后自动消解。 */
export function offerDeliveryWorkItemProjection(scope: TenantScope) {
  const isOwner = scope.platformRole === "platform_owner" ? 1 : 0;
  const companySql = `CASE WHEN json_valid(o.values_json) THEN COALESCE(NULLIF(trim(json_extract(o.values_json,'$.companyName')),''),'') ELSE '' END`;
  const issuerLabelSql = `COALESCE(NULLIF(trim(issuer.display_name),''),o.issuer_username)`;
  const pathSql = `'/recruitment?view=offers&applicationId='||o.application_id||'&offerId='||o.id||'&offerVersion='||o.version`;
  return {
    sql: `SELECT o.account_group_id,
      'offer-delivery:'||o.id||':'||o.status AS id,
      o.issuer_username AS created_by,
      x.username AS assigned_to,
      'offer_delivery' AS item_type,
      '' AS project_id,
      CASE o.status
        WHEN 'pending_owner' THEN '${OFFER_APPROVAL_SOURCE}'
        WHEN 'approved' THEN '${OFFER_SEND_SOURCE}'
        ELSE '${OFFER_REVISION_SOURCE}'
      END AS source_type,
      o.id AS source_id,
      CASE o.status
        WHEN 'pending_owner' THEN '审批录用通知书：'||c.name
        WHEN 'approved' THEN '发送录用通知书：'||c.name
        ELSE '修改录用通知书：'||c.name
      END AS title,
      r.title || CASE WHEN (${companySql})<>'' THEN ' · '||(${companySql}) ELSE '' END || CASE o.status
        WHEN 'pending_owner' THEN ' · 制单人 '||(${issuerLabelSql})
        WHEN 'approved' THEN ' · 已批准，请尽快发送'
        ELSE CASE WHEN trim(o.owner_comment)<>'' THEN ' · 已退回：'||substr(trim(o.owner_comment),1,60) ELSE ' · 已退回，请查看审批意见' END
      END AS detail,
      'high' AS priority,
      'pending' AS status,
      o.expires_at AS due_at,
      '' AS snoozed_until,
      '' AS deleted_at,
      json_object('originPath',${pathSql},'offerId',o.id,'offerVersion',o.version,'applicationId',o.application_id) AS metadata,
      o.version AS version,
      o.created_at AS created_at,
      o.updated_at AS updated_at,
      'ws_default' AS workspace_id
      ${latestOfferFromSql}
      JOIN actor x ON x.account_group_id=o.account_group_id
      WHERE ${latestOfferWhereSql}
      AND o.account_group_id=?
      AND (
        (?=1 AND o.status='pending_owner' AND ${validSnapshotSql})
        OR (lower(o.issuer_username)=lower(x.username) AND app.status='active' AND (
          (o.status='approved' AND ${validSnapshotSql}) OR o.status='rejected'
        ))
      )`,
    bindings: [scope.accountGroupId, isOwner],
  };
}

/** 供 /api/summary 与顶部灵动岛读取当前账号的 Offer 待处理直达提醒（最多 6 条）。 */
export async function listOfferDeliveryReminders(
  db: D1Database,
  scope: TenantScope,
  limit = 6,
): Promise<OfferDeliveryReminder[]> {
  if (scope.effectiveRole === "visitor") return [];
  const isOwner = scope.platformRole === "platform_owner" ? 1 : 0;
  type ReminderRow = {
    id: string;
    application_id: string;
    version: number;
    status: "pending_owner" | "approved" | "rejected";
    expires_at: string;
    candidate_name: string;
    position_title: string;
    company_name: string;
  };
  const { results } = await db
    .prepare(
      `SELECT o.id, o.application_id, o.version, o.status, o.expires_at,
        c.name AS candidate_name, r.title AS position_title,
        CASE WHEN json_valid(o.values_json) THEN COALESCE(NULLIF(trim(json_extract(o.values_json,'$.companyName')),''),'') ELSE '' END AS company_name
       ${latestOfferFromSql}
       WHERE ${latestOfferWhereSql}
       AND o.account_group_id=?
       AND (
         (?=1 AND o.status='pending_owner' AND ${validSnapshotSql})
         OR (lower(o.issuer_username)=lower(?) AND app.status='active' AND (
           (o.status='approved' AND ${validSnapshotSql}) OR o.status='rejected'
         ))
       )
       ORDER BY CASE o.status WHEN 'pending_owner' THEN 0 WHEN 'rejected' THEN 1 ELSE 2 END, o.expires_at ASC, o.updated_at DESC
       LIMIT ?`,
    )
    .bind(scope.accountGroupId, isOwner, scope.actorUsername, Math.max(1, Math.min(12, limit)))
    .all<ReminderRow>();

  return (results ?? []).map((row) => {
    const event: OfferDeliveryNoticeEvent =
      row.status === "pending_owner" ? "submitted" : row.status === "approved" ? "approved" : "rejected";
    const title =
      event === "submitted"
        ? `审批录用通知书：${row.candidate_name}`
        : event === "approved"
          ? `发送录用通知书：${row.candidate_name}`
          : `修改录用通知书：${row.candidate_name}`;
    const statusLabel = event === "submitted" ? "待审批" : event === "approved" ? "待发送" : "已退回";
    return {
      id: `${row.id}:${row.version}:${row.status}`,
      event,
      title,
      detail: [row.position_title, row.company_name].filter(Boolean).join(" · "),
      statusLabel,
      href: buildOfferDeliveryPath(row.application_id, row.id, row.version),
      dueAt: row.expires_at,
    };
  });
}

/** 飞书出站时反查真实 Offer 行组装安全卡片：不含薪资与自由文本意见，防伪造且自动跳过已过期或已处理记录。 */
export async function resolveOfferDeliveryFeishuCard(
  db: D1Database,
  accountGroupId: string,
  recipientUserId: string,
  recipientUsername: string,
  offerId: string,
  event: string,
  nowIso: string,
): Promise<FeishuCardContent | null> {
  if (event !== "submitted" && event !== "approved" && event !== "rejected") return null;
  if (!offerId) return null;
  const expectedStatus = event === "submitted" ? "pending_owner" : event;
  const row = await db
    .prepare(
      `SELECT o.id, o.application_id, o.version, o.status, o.issuer_username, o.expires_at,
        c.name AS candidate_name, r.title AS position_title,
        CASE WHEN json_valid(o.values_json) THEN COALESCE(NULLIF(trim(json_extract(o.values_json,'$.companyName')),''),'') ELSE '' END AS company_name
       FROM recruitment_offer_deliveries o
       JOIN recruitment_applications app
         ON app.account_group_id=o.account_group_id AND app.id=o.application_id AND app.deleted_at=''
       JOIN recruitment_candidates c
         ON c.account_group_id=app.account_group_id AND c.id=app.candidate_id AND c.deleted_at=''
       JOIN recruitment_requisitions r
         ON r.account_group_id=app.account_group_id AND r.id=app.requisition_id AND r.deleted_at=''
       WHERE o.account_group_id=? AND o.id=? AND o.status=?
       LIMIT 1`,
    )
    .bind(accountGroupId, offerId, expectedStatus)
    .first<{
      id: string;
      application_id: string;
      version: number;
      status: string;
      issuer_username: string;
      expires_at: string;
      candidate_name: string;
      position_title: string;
      company_name: string;
    }>();
  if (!row) return null;

  if (event === "submitted") {
    if (row.expires_at <= nowIso) return null;
    const isOwner = await db
      .prepare("SELECT 1 FROM forge_users WHERE id=? AND platform_role='platform_owner' AND status='active'")
      .bind(recipientUserId)
      .first();
    if (!isOwner) return null;
  } else if (row.issuer_username.toLowerCase() !== recipientUsername.toLowerCase()) {
    return null;
  }

  const headerLines = [
    `候选人：${row.candidate_name}${row.position_title ? ` · ${row.position_title}` : ""}`,
    row.company_name ? `录用公司：${row.company_name}` : "",
  ].filter(Boolean);
  const path = buildOfferDeliveryPath(row.application_id, row.id, row.version);

  if (event === "submitted") {
    return {
      title: "FORGE · 录用通知书待审批",
      detail: [...headerLines, `回复截止：${formatCstTime(row.expires_at)}`, "请打开本站核对并完成审批。"].join("\n"),
      path,
    };
  }
  if (event === "approved") {
    return {
      title: "FORGE · 录用通知书已批准",
      detail: [...headerLines, "站点负责人已批准本版本，请尽快回站核对并发送。"].join("\n"),
      path,
    };
  }
  return {
    title: "FORGE · 录用通知书已退回",
    detail: [...headerLines, "站点负责人已退回本版本，请回站查看审批意见并修改后重新提交。"].join("\n"),
    path,
  };
}
