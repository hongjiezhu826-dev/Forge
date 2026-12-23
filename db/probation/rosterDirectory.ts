import { getRuntimeEnv } from "../../app/runtimeEnv";
import { feishuConfig,feishuDirectoryIdentity,type FeishuConfig,type FeishuStableIdentity } from "../../lib/server/feishuClient";
import type { TenantScope } from "../accountGroupTypes";
import type { BotApp } from "../probationBotRecipients";
import { internalBotAccountGroupPattern } from "../../lib/server/internalBotAuth";

export function probationBotSettings(): BotApp | null {
  const appId = getRuntimeEnv("HR_BOT_PROBATION_APP_ID")?.trim();
  const groupId = (getRuntimeEnv("HR_BOT_PROBATION_ACCOUNT_GROUP_ID") || getRuntimeEnv("FORGE_INTERNAL_BOT_ACCOUNT_GROUP_ID"))?.trim();
  const tenantKey = getRuntimeEnv("HR_BOT_PROBATION_TENANT_KEY")?.trim();
  const origin = getRuntimeEnv("FORGE_PUBLIC_ORIGIN")?.trim();
  if (
    !appId ||
    !groupId ||
    !internalBotAccountGroupPattern.test(groupId) ||
    !tenantKey ||
    !origin ||
    !/^cli_[A-Za-z0-9_-]+$/.test(appId)
  )
    return null;
  try {
    const url = new URL(origin);
    if (url.origin !== origin || url.protocol !== "https:") return null;
  } catch {
    return null;
  }
  return { appId, groupId, tenantKey, origin };
}
export function probationBotSendConfig(): FeishuConfig | null {
  const app = probationBotSettings();
  if (!app) return null;
  const sharedId = getRuntimeEnv("FEISHU_HR_SUPPLIES_RETURN_APP_ID")?.trim();
  const appSecret =
    getRuntimeEnv("HR_BOT_PROBATION_APP_SECRET")?.trim() ||
    (sharedId === app.appId
      ? getRuntimeEnv("FEISHU_HR_SUPPLIES_RETURN_APP_SECRET")?.trim()
      : undefined);
  return appSecret ? { ...app, appSecret } : null;
}
export type RosterApps = { webApp: string; hrApp: string; tenant: string };
export type DirectoryCheck = (
  unionId: string,
) => Promise<(FeishuStableIdentity & { openId: string }) | null | undefined>;
export function rosterDirectory(scope: Pick<TenantScope,"accountGroupId">): {
  apps: RosterApps | null;
  verify: DirectoryCheck;
} {
  const web = feishuConfig(), hr = probationBotSettings();
  const apps =
    web &&
    hr &&
    web.groupId === scope.accountGroupId &&
    hr.groupId === scope.accountGroupId &&
    web.tenantKey === hr.tenantKey
      ? { webApp: web.appId, hrApp: hr.appId, tenant: hr.tenantKey }
      : null;
  return {
    apps,
    verify: (union) => {
      const directory = probationBotSendConfig();
      return directory && apps
        ? feishuDirectoryIdentity(
            directory,
            { type: "union_id", id: union },
            AbortSignal.timeout(6000),
          )
        : Promise.resolve(null);
    },
  };
}
