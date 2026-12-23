import { directoryGeneration, freshDirectoryGeneration } from '../core/feishuDirectorySql';
import { probationBotSendConfig } from "../probationBotIdentity";
import { activePeople } from "../probation/access";
import { feishuCallbackToken, feishuConfig } from "../../lib/server/feishuClient";
import { DomainError, expectedHttpError } from "../../lib/server/httpErrors";

export const weeklyActors = `SELECT u.account_group_id,u.id,u.name,u.role FROM (
  SELECT account_group_id,id,name,role FROM (${activePeople})
  UNION ALL SELECT g.id,p.id,coalesce(nullif(p.display_name,''),p.username),'owner'
    FROM account_groups g CROSS JOIN forge_users p WHERE p.platform_role='platform_owner' AND p.status='active'
    AND NOT EXISTS(SELECT 1 FROM forge_credential_reset_requirements x WHERE x.user_id=p.id AND x.resolved_at='')
  ) u JOIN account_groups g ON g.id=u.account_group_id AND g.status='active'
  WHERE NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs j WHERE j.target_group_id=g.id)`;
export const reviewerRoles = "('owner','site_admin','hrvp')";

export function weeklyChannels(group?: string) {
  const web = feishuConfig(), hr = probationBotSendConfig();
  if (!web || !feishuCallbackToken() || (group && web.groupId !== group)) return null;
  return { web, hr: hr?.groupId === web.groupId && hr.tenantKey === web.tenantKey ? hr : null };
}
export type WeeklyChannels = NonNullable<ReturnType<typeof weeklyChannels>>;
function boundPeople(channels: WeeklyChannels) {
  return {
    sql: `SELECT a.id,a.name,a.role,
        CASE WHEN b.app_id=? THEN 'open_id' ELSE 'union_id' END AS addressType,
        CASE WHEN b.app_id=? THEN b.open_id ELSE b.verified_union_id END AS address
      FROM (${weeklyActors}) a JOIN feishu_bindings b ON b.account_group_id=a.account_group_id AND b.user_id=a.id
      WHERE a.account_group_id=? AND b.enabled=1 AND b.tenant_key=? AND
      ((b.app_id=? AND b.open_id GLOB 'ou_?*') OR
       (b.app_id=? AND b.verified_binding_id=b.id AND b.verified_union_id GLOB 'on_?*'))`,
    args: [channels.web.appId, channels.web.appId, channels.web.groupId, channels.web.tenantKey, channels.web.appId, channels.hr?.appId ?? ""],
  };
}

/** The callback-enabled web bot uses union IDs for HR-directory contacts. Open IDs never cross apps. */
export function weeklyRecipients(channels: WeeklyChannels) {
  const local = boundPeople(channels);
  return {
    sql: `${local.sql} UNION ALL SELECT 'feishu:' || p.id,p.name,'directory','union_id',p.union_id
      FROM probation_org_people p JOIN probation_org_state s ON ${directoryGeneration}
      JOIN account_groups g ON g.id=p.account_group_id AND g.status='active'
      WHERE p.account_group_id=? AND p.hr_app=? AND p.web_app=? AND p.tenant_key=? AND p.union_id GLOB 'on_?*'
        AND ${freshDirectoryGeneration}
        AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs j WHERE j.target_group_id=g.id)
        AND NOT EXISTS(SELECT 1 FROM feishu_bindings b WHERE b.account_group_id=g.id AND b.tenant_key=p.tenant_key
          AND ((b.app_id=p.hr_app AND b.open_id=p.hr_open_id) OR (b.verified_binding_id=b.id AND b.verified_union_id=p.union_id))
          AND (b.enabled=0 OR NOT EXISTS(SELECT 1 FROM (${weeklyActors}) a WHERE a.account_group_id=g.id AND a.id=b.user_id)))`,
    args: [...local.args, channels.web.groupId, channels.hr?.appId ?? "", channels.web.appId, channels.web.tenantKey],
  };
}
export function businessError(code: string, publicMessage: string, status = 409) {
  return new DomainError({ code, publicMessage, status, reasonCode: code.toLowerCase() });
}
export function objectInput(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw expectedHttpError("invalid_request");
  return value as Record<string, unknown>;
}
