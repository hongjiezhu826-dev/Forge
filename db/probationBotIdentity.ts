import { probationBotSettings } from "./probation/rosterDirectory";
export { probationBotSettings,probationBotSendConfig } from "./probation/rosterDirectory";
import {
  resolveAccountGroupContext,
  revalidateTenantScope,
} from "../app/auth/accountGroupContext";
import { DomainError, expectedHttpError } from "../lib/server/httpErrors";
import {
  FeishuError,
  feishuBotProfile,
  feishuCallbackToken,
  feishuConfig,
  feishuPersonIdPatterns,
  type FeishuConfig,
  type FeishuStableIdentity,
} from "../lib/server/feishuClient";
import {
  recipientForUser,
  userForSender,
  type IdentityApps,
  type BotApp,
} from "./probationBotRecipients";
import { probationTaskLink } from "../lib/probation/taskLink";
import type { Stage } from "../lib/probation/types";
import { listCases } from "./probation/reads";
import { listProbationTasks, liveProbationTaskMatch } from "./probationTasks";
import { activeCaseManagers, probationAccess } from "./probation/access";
import { tenantMutationGuard } from "./tenantScope";
import type { TenantScope } from "./accountGroupTypes";
const stages: Record<Stage, string> = {
  goals: "目标签署",
  tracking: "执行与验收",
  self: "员工自评",
  manager: "主管评估",
  approval: "结果办理",
  closing: "结果办理",
  archived: "已归档",
};
export function probationIdentityApps(app: BotApp): IdentityApps {
  const configured = feishuConfig();
  const web = configured?.groupId === app.groupId && configured.tenantKey === app.tenantKey ? configured : null;
  const directory = probationBotSettings();
  const otherAppId = web?.appId === app.appId && directory?.groupId === app.groupId && directory.tenantKey === app.tenantKey
    ? directory.appId : web?.appId ?? app.appId;
  return {
    bot: app,
    web,
    sender: app.appSecret ? { ...app, appSecret: app.appSecret } : web?.appId === app.appId ? web : null,
    otherAppId,
  };
}
const unlinked = () =>
  new DomainError({
    code: "PROBATION_BOT_UNLINKED",
    status: 403,
    publicMessage:
      "暂未核对到你的公司账号，请联系人力资源部核对员工档案和飞书账号。",
    reasonCode: "probation_bot_unlinked",
  });
type PersonalBotStatus = "platform" | "linked" | "unlinked" | "unavailable";
export type ProbationBotStatus =
  | { configured: false; linked: false; queryEnabled: false; pushEnabled: false }
  | {
      configured: true;
      botName: string | null;
      botActive: boolean | null;
      botUrl: string;
      personal: PersonalBotStatus;
      linked: boolean;
      queryEnabled: boolean;
      pushEnabled: boolean;
    };

async function personalBotStatus(
  db: D1Database, scope: TenantScope, app: BotApp, signal: AbortSignal,
): Promise<PersonalBotStatus> {
  if (scope.platformRole === "platform_owner") return "platform";
  try {
    const recipient = await probationBotRecipient(db, app, scope.actorUserId, { signal });
    return recipient ? "linked" : "unlinked";
  } catch (error) {
    if (error instanceof FeishuError) return "unavailable";
    throw error;
  }
}

export async function probationBotStatus(
  db: D1Database,
  scope: TenantScope,
  app: FeishuConfig | null,
): Promise<ProbationBotStatus> {
  await revalidateTenantScope(db, scope);
  if (scope.effectiveRole === "visitor")
    throw expectedHttpError("access_denied");
  if (!app || scope.accountGroupId !== app.groupId)
    return { configured: false, linked: false, queryEnabled: false, pushEnabled: false };
  const deadline = AbortSignal.timeout(4000);
  const [bot, personal] = await Promise.all([
    feishuBotProfile(app, deadline),
    personalBotStatus(db, scope, app, deadline),
  ]);
  // A role or membership may have changed while Feishu was answering.
  await revalidateTenantScope(db, scope);
  return {
    configured: true,
    botName: bot?.name ?? null,
    botActive: bot?.active ?? null,
    botUrl: "https://applink.feishu.cn/client/bot/open?appId=" + encodeURIComponent(app.appId),
    personal,
    linked: personal === "linked",
    queryEnabled: bot?.active !== false && !!feishuCallbackToken(),
    pushEnabled: bot?.active !== false,
  };
}
async function liveScope(db: D1Database, group: string, userId: string, supervisorCaseId?: string) {
  const user = await db
    .prepare(
      `SELECT u.username FROM forge_users u WHERE u.id=? AND u.status='active' AND (
        u.platform_role='standard' OR EXISTS(SELECT 1 FROM probation_cases c JOIN (${activeCaseManagers}) p
          ON p.account_group_id=c.account_group_id AND p.id=c.manager_id WHERE c.account_group_id=? AND c.id=?
          AND c.manager_id=u.id AND c.deleted_at IS NULL AND json_extract(c.record_json,'$.managerAssignment')='case'))`,
    )
    .bind(userId, group, supervisorCaseId ?? null)
    .first<{ username: string }>();
  if (!user) return null;
  try {
    const scope = await resolveAccountGroupContext(
      db,
      { userId, username: user.username },
      group,
    );
    if (!scope || scope.effectiveRole === "visitor") return null;
    const frozen = await db
      .prepare(
        "SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=?",
      )
      .bind(group)
      .first();
    return frozen ? null : scope;
  } catch (error) {
    if (error instanceof DomainError && [401, 403, 409].includes(error.status))
      return null;
    throw error;
  }
}
export async function probationBotRecipient(
  db: D1Database,
  app: BotApp,
  userId: string,
  { signal, supervisorCaseId }: { signal?: AbortSignal; supervisorCaseId?: string } = {},
) {
  const scope = await liveScope(db, app.groupId, userId, supervisorCaseId);
  if (!scope) return null;
  const identity = await recipientForUser(
    db,
    probationIdentityApps(app),
    userId,
    signal,
  );
  if (!identity) return null;
  const guard = tenantMutationGuard(scope);
  const current = await db
    .prepare(`SELECT 1 WHERE (${guard.sql}) AND EXISTS(${identity.proof.sql})`)
    .bind(...guard.bindings, ...identity.proof.args)
    .first();
  return current ? { ...identity, scope } : null;
}
export async function probationBotActor(
  db: D1Database,
  app: BotApp,
  openId: string,
  sender: FeishuStableIdentity = {},
) {
  if (
    (sender.userId !== undefined &&
      !feishuPersonIdPatterns.user_id.test(sender.userId)) ||
    (sender.unionId !== undefined &&
      !feishuPersonIdPatterns.union_id.test(sender.unionId))
  )
    throw unlinked();
  const link = await userForSender(
    db,
    probationIdentityApps(app),
    openId,
    sender,
  );
  const scope = link && (await liveScope(db, app.groupId, link.userId));
  if (!scope || !link) throw unlinked();
  return {...link,scope};
}

export async function probationBotQuery(
  db: D1Database, app: BotApp, openId:string, sender:FeishuStableIdentity = {},
) {
  const link=await probationBotActor(db,app,openId,sender);
  const {scope}=link;
  const [tasks, list] = await Promise.all([
    listProbationTasks(db, scope, 4),
    listCases(
      db,
      scope,
      new URLSearchParams({
        view: scope.effectiveRole === "department_manager" ? "team" : "mine",
        pageSize: "4",
      }),
      // Case summaries in chat follow the participant grants rechecked below. Assigned HR tasks come from the inbox.
      { includeAssignedHr: false },
    ),
  ]);
  // The two candidate lists can have been read before a handover, case mutation or unlink.
  // Return only rows verified in the same final snapshot as the bot identity and session.
  const guard = tenantMutationGuard(scope);
  const identity = db
    .prepare(`SELECT 1 WHERE EXISTS(${link.proof.sql}) AND (${guard.sql})`)
    .bind(...link.proof.args, ...guard.bindings);
  const candidatesByCase = new Map(list.cases.map((c) => [c.id, c]));
  const taskChecks = tasks.map((t) => {
    const match = liveProbationTaskMatch(scope, t.caseId, t.key, t.dueOn);
    const summary = candidatesByCase.get(t.caseId);
    return db
      .prepare(
        match.sql +
          " AND t.title=? AND e.name=?" +
          (summary ? " AND c.revision=?" : ""),
      )
      .bind(
        ...match.args,
        t.title,
        t.employeeName,
        ...(summary ? [summary.revision] : []),
      );
  });
  const grants =
    scope.effectiveRole === "department_manager"
      ? [probationAccess(scope, "manager")]
      : [
          probationAccess(scope, "employee"),
          probationAccess(scope, "manager"),
        ];
  const authorized = grants.map((g) => "(" + g.sql + ")").join(" OR ");
  const bindings = grants.flatMap((g) => g.bindings);
  const caseChecks = list.cases.map((c) =>
    db
      .prepare(
        "SELECT 1 FROM probation_cases c WHERE c.id=? AND c.revision=? AND (" +
          authorized +
          ")",
      )
      .bind(c.id, c.revision, ...bindings),
  );
  const verified = await db.batch([identity, ...taskChecks, ...caseChecks]);
  if (!verified[0].results.length) throw unlinked();
  const currentTasks = tasks.filter(
    (_, i) => verified[1 + i].results.length > 0,
  );
  const currentCases = list.cases.filter(
    (_, i) => verified[1 + tasks.length + i].results.length > 0,
  );
  const signing = (c: (typeof list.cases)[number]) =>
    [
      c.activeVersion ? "V" + c.activeVersion + " 已双方确认" : "尚无生效目标",
      c.pendingVersion ? "V" + c.pendingVersion + " 办理中" : "",
    ]
      .filter(Boolean)
      .join(" · ");
  const casesById = new Map(currentCases.map((c) => [c.id, c]));
  const items = currentTasks.map((t) => {
    const current = casesById.get(t.caseId);
    return {
      title: t.title,
      detail: [
        t.employeeName,
        current && signing(current),
        t.dueOn && "截止 " + t.dueOn,
      ]
        .filter(Boolean)
        .join(" · "),
      path: probationTaskLink(t.caseId, t.key),
    };
  });
  const linkedCases = new Set(currentTasks.map((t) => t.caseId));
  for (const c of currentCases) {
    if (linkedCases.has(c.id) || items.length >= 6) continue;
    items.push({
      title: c.employeeName + " · " + stages[c.stage],
      detail: signing(c),
      path: "/probation/" + encodeURIComponent(c.id),
    });
  }
  return {
    origin: app.origin,
    items,
    message: items.length
      ? "以下是与你有关的试用期事项。"
      : "当前没有与你有关的试用期待办或档案。",
  };
}
