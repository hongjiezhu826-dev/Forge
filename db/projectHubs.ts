import { env } from "cloudflare:workers";

import type {
  LedgerItem,
  ProjectAction,
  ProjectHub,
  ProjectMilestone,
  ProjectRole,
} from "../app/projects/projectHubTypes";
import { hasOwnerPermissions, type UserRole } from "../app/auth/roles";
import { DomainError, expectedHttpError } from "../lib/server/httpErrors";
import {
  prepareTenantFileCompensationUpsert,
  processTenantFileCompensationsForRecord,
} from "./fileCompensations";
import { prepareTenantUserSummaryInvalidation } from "./userSummaryInvalidation";
import type { AccountGroupContext, TenantScope } from "./accountGroupTypes";
import { projectScope, projectAccessPredicate, projectAccessCheck } from "./projectTenancy";
import { runTenantTransaction, tenantRequireChanges, tenantTransactionCheck } from "./tenantTransactions";
import { tenantMutationGuard } from "./tenantScope";
import { tenantActivityStatements } from "./tenantActivity";
import { lifecycleAudit } from "./operationLifecycleAudit";
import { purgeRows } from "./operationPurgeRows";
import { assertActiveTemplateType, loadTenantTemplate, templateObject, templateTaskTitles, tenantTemplateCheck } from "./templateTenancy";
import { prepareTemplateProjectFiles } from "./templateFiles";
import {eligibleProjectMemberSql} from './projectCollaboration';



type ProjectHubRow = {
  lifecycle?: ProjectHub['lifecycle'];
  id: string;
  username: string;
  name: string;
  source: string;
  status: string;
  payload: string;
  created_at: string;
  updated_at: string;
  deleted_at?: string;
  version?: number;
  workspace_id?: string;
  access_role?: string;
  direct_access?: number;
};

function getD1() { return (env as { DB?: D1Database }).DB ?? null; }

function text(value: unknown, max = 4_000) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function record(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function list(value: unknown) {
  return Array.isArray(value) ? value : [];
}

function ledgerFromSnapshot(snapshot: Record<string, unknown>): LedgerItem[] {
  const evidence = list(snapshot.evidence).slice(0, 20).map((raw) => {
    const item = record(raw);
    return {
      id: text(item.id, 120) || crypto.randomUUID(),
      type: "fact" as const,
      state:
        item.state === "confirmed"
          ? ("confirmed" as const)
          : item.state === "refuted"
            ? ("disputed" as const)
            : ("pending" as const),
      statement: text(item.claim),
      source: text(item.sourceDetail) || text(item.sourceType),
      nextValidation: text(item.validationTask),
    };
  });
  const hypotheses = list(snapshot.hypotheses).slice(0, 20).map((raw) => {
    const item = record(raw);
    return {
      id: text(item.id, 120) || crypto.randomUUID(),
      type: "hypothesis" as const,
      state:
        item.status === "confirmed"
          ? ("confirmed" as const)
          : item.status === "refuted"
            ? ("disputed" as const)
            : ("pending" as const),
      statement: text(item.title),
      source: text(item.evidenceFor),
      nextValidation: text(item.validationTask),
    };
  });
  return [...evidence, ...hypotheses].filter((item) => item.statement);
}

function actionsFromSnapshot(snapshot: Record<string, unknown>): ProjectAction[] {
  return list(snapshot.pilotActions)
    .slice(0, 20)
    .map((raw) => {
      const item = record(raw);
      const rawStatus = text(item.status);
      return {
        id: text(item.id, 120) || crypto.randomUUID(),
        task: text(item.action),
        owner: text(item.owner, 200),
        startDate: text(item.startDate, 20),
        dueDate: text(item.dueDate, 20),
        milestoneId: text(item.milestoneId, 120),
        dependsOn: list(item.dependsOn).slice(0, 20).map((value) => text(value, 120)).filter(Boolean),
        progress: rawStatus.includes("完成") ? 100 : rawStatus.includes("进行") ? 50 : 0,
        deliverable: text(item.resultSignal),
        status:
          rawStatus.includes("完成")
            ? ("done" as const)
            : rawStatus.includes("进行")
              ? ("doing" as const)
              : rawStatus.includes("阻")
                ? ("blocked" as const)
                : ("todo" as const),
      };
    })
    .filter((item) => item.task);
}

function milestonesFromSnapshot(snapshot: Record<string, unknown>): ProjectMilestone[] {
  return list(snapshot.milestones).slice(0, 40).flatMap((raw) => {
    const item = record(raw);
    const title = text(item.title, 240);
    if (!title) return [];
    return [{
      id: text(item.id, 120) || crypto.randomUUID(),
      title,
      startDate: text(item.startDate, 20),
      dueDate: text(item.dueDate, 20),
      owner: text(item.owner, 200),
      deliverable: text(item.deliverable),
      status: ["planned", "doing", "done", "blocked"].includes(text(item.status))
        ? text(item.status) as ProjectMilestone["status"]
        : "planned",
    }];
  });
}

function blankHub(source: ProjectHub["source"], snapshotValue: unknown): ProjectHub {
  const snapshot = record(snapshotValue);
  const directCreate = snapshot.directCreate === true;
  const workspaceType =
    snapshot.workspaceType === "forge" ? ("forge" as const) : ("delivery" as const);
  const now = new Date().toISOString();
  const contradictions = list(snapshot.contradictions);
  const firstContradiction = record(contradictions[0]);
  const causality = record(snapshot.causality);
  const mechanisms = list(snapshot.mechanisms);
  const firstMechanism = record(mechanisms[0]);
  return {
    id: `PH-${crypto.randomUUID()}`,
    version: 1,
    workspaceId: "ws_default",
    name:
      text(snapshot.projectName, 240) ||
      (directCreate ? "未命名项目" : "未命名锻造项目"),
    workspaceType,
    source,
    templateSource: text(snapshot.templateId, 120)
      ? { id: text(snapshot.templateId, 120), version: Math.max(1, Number(snapshot.templateVersion) || 1) }
      : null,
    status: "framing",
    currentJudgment:
      text(causality.rationale) ||
      [text(snapshot.currentResult), text(snapshot.targetResult)]
        .filter(Boolean)
        .join(" → "),
    majorContradiction: text(firstContradiction.title),
    managementDecision: text(snapshot.managementDecision),
    evidence: ledgerFromSnapshot(snapshot),
    actions: actionsFromSnapshot(snapshot),
    milestones: milestonesFromSnapshot(snapshot),
    verification: {
      signal: text(firstMechanism.successSignal),
      baseline: text(snapshot.currentResult),
      target: text(snapshot.targetResult),
      reviewDate: "",
      correction: "",
    },
    onboarding: {
      path: "",
      turns: [],
      organized: [],
      readyForDraft: false,
      draft: {
        name: "",
        currentJudgment: "",
        majorContradiction: "",
        managementDecision: "",
      },
      completed: Boolean(
        directCreate ||
        text(causality.rationale) ||
          text(snapshot.currentResult) ||
          text(snapshot.targetResult),
      ),
    },
    ownerUsername: "",
    accessRole: "pm",
    createdAt: now,
    updatedAt: now,
  };
}

function normalizeHub(value: unknown, existing?: ProjectHub, currentActions?: ReadonlyMap<string, ProjectAction>): ProjectHub {
  const item = record(value);
  const base = existing ?? blankHub("blank", {});
  const source = ["blank", "workbench", "quickstart", "rookie", "forge"].includes(
    text(item.source),
  )
    ? (text(item.source) as ProjectHub["source"])
    : base.source;
  const status = [
    "framing",
    "validating",
    "executing",
    "reviewing",
    "closed",
  ].includes(text(item.status))
    ? (text(item.status) as ProjectHub["status"])
    : base.status;
  const evidence = list(item.evidence).slice(0, 60).map((raw) => {
    const entry = record(raw);
    return {
      id: text(entry.id, 120) || crypto.randomUUID(),
      type: ["fact", "hypothesis", "gap"].includes(text(entry.type))
        ? (text(entry.type) as LedgerItem["type"])
        : "gap",
      state: ["pending", "confirmed", "disputed"].includes(text(entry.state))
        ? (text(entry.state) as LedgerItem["state"])
        : "pending",
      statement: text(entry.statement),
      source: text(entry.source),
      nextValidation: text(entry.nextValidation),
    };
  });
  const actions = !Array.isArray(item.actions) ? base.actions : item.actions.map((raw): ProjectAction => {
    const supplied = record(raw);
    const id = typeof supplied.id === "string" ? supplied.id.trim() : "";
    const previous = currentActions?.get(id);
    const entry = { ...previous, ...supplied };
    const status = ["todo", "doing", "done", "blocked"].includes(text(entry.status))
      ? text(entry.status) as ProjectAction["status"] : "todo";
    let progress = previous && entry.progress === previous.progress ? previous.progress
      : Number.isFinite(Number(entry.progress)) ? Math.max(0, Math.min(100, Math.round(Number(entry.progress)))) : 0;
    // The status picker submits the old progress, while the progress field keeps the old status.
    if (status === "done") progress = 100;
    else if (status === "todo" && previous && previous.status !== "todo") progress = 0;
    else if (status === "doing" && previous?.status !== "doing" && (!progress || previous?.status === "done" && progress === 100)) progress = 50;
    return {
      id: previous?.id || text(id, 120) || crypto.randomUUID(),
      version: previous && typeof supplied.version === "number" ? supplied.version : previous?.version,
      task: previous && entry.task === previous.task ? previous.task : text(entry.task),
      owner: previous && entry.owner === previous.owner ? previous.owner : text(entry.owner, 200),
      startDate: text(entry.startDate, 20),
      dueDate: text(entry.dueDate, 20),
      milestoneId: text(entry.milestoneId, 120),
      dependsOn: list(entry.dependsOn).slice(0, Math.max(20, previous?.dependsOn.length ?? 0)).map((value) => text(value, 120)).filter(Boolean),
      progress,
      deliverable: previous && entry.deliverable === previous.deliverable ? previous.deliverable : text(entry.deliverable),
      status,
      sourceType: previous?.sourceType ?? (text(entry.sourceType, 40) || "project"),
      sourceId: previous?.sourceId ?? text(entry.sourceId, 160),
      itemType: previous?.itemType ?? (text(entry.itemType, 40) || "task"),
      priority: previous && entry.priority === previous.priority ? previous.priority : ["low", "medium", "high", "urgent"].includes(text(entry.priority))
        ? text(entry.priority)
        : "medium",
    };
  });
  const milestones = list(item.milestones).slice(0, 40).flatMap((raw) => {
    const entry = record(raw);
    const title = text(entry.title, 240);
    if (!title) return [];
    return [{
      id: text(entry.id, 120) || crypto.randomUUID(),
      title,
      startDate: text(entry.startDate, 20),
      dueDate: text(entry.dueDate, 20),
      owner: text(entry.owner, 200),
      deliverable: text(entry.deliverable),
      status: ["planned", "doing", "done", "blocked"].includes(text(entry.status))
        ? (text(entry.status) as ProjectMilestone["status"])
        : ("planned" as const),
    }];
  });
  const verification = record(item.verification);
  const onboarding = record(item.onboarding);
  const onboardingPath = ["unclear", "challenge", "execute"].includes(
    text(onboarding.path),
  )
    ? (text(onboarding.path) as ProjectHub["onboarding"]["path"])
    : base.onboarding.path;
  const onboardingTurns = list(onboarding.turns).flatMap((raw) => {
    const entry = record(raw);
    const content = text(entry.content, 4_000);
    if (!content) return [];
    return [{
      id: text(entry.id, 120) || crypto.randomUUID(),
      role: entry.role === "user" ? ("user" as const) : ("forge" as const),
      content,
      createdAt: text(entry.createdAt, 40) || new Date().toISOString(),
    }];
  });
  const organized = list(onboarding.organized).slice(0, 60).flatMap((raw) => {
    const entry = record(raw);
    const statement = text(entry.statement);
    if (!statement) return [];
    return [{
      id: text(entry.id, 120) || crypto.randomUUID(),
      type: ["fact", "hypothesis", "gap"].includes(text(entry.type))
        ? (text(entry.type) as LedgerItem["type"])
        : ("gap" as const),
      state: ["pending", "confirmed", "disputed"].includes(text(entry.state))
        ? (text(entry.state) as LedgerItem["state"])
        : ("pending" as const),
      statement,
      source: text(entry.source),
      nextValidation: text(entry.nextValidation),
    }];
  });
  const onboardingDraft = record(onboarding.draft);
  const workspaceType =
    item.workspaceType === "forge" || item.workspaceType === "delivery"
      ? item.workspaceType
      : source === "blank" && onboardingTurns.length > 0
        ? "forge"
        : base.workspaceType;
  const templateSource = record(item.templateSource);
  return {
    ...base,
    id: existing ? existing.id : text(item.id, 120) || base.id,
    name: text(item.name, 240) || base.name,
    workspaceType,
    source,
    templateSource: text(templateSource.id, 120)
      ? { id: text(templateSource.id, 120), version: Math.max(1, Number(templateSource.version) || 1) }
      : base.templateSource,
    status,
    currentJudgment: text(item.currentJudgment),
    majorContradiction: text(item.majorContradiction),
    managementDecision: text(item.managementDecision),
    evidence,
    actions,
    milestones,
    verification: {
      signal: text(verification.signal),
      baseline: text(verification.baseline),
      target: text(verification.target),
      reviewDate: text(verification.reviewDate, 20),
      correction: text(verification.correction),
    },
    onboarding: {
      path: onboardingPath,
      turns: onboardingTurns,
      organized,
      readyForDraft: onboarding.readyForDraft === true,
      draft: {
        name: text(onboardingDraft.name, 240),
        currentJudgment: text(onboardingDraft.currentJudgment),
        majorContradiction: text(onboardingDraft.majorContradiction),
        managementDecision: text(onboardingDraft.managementDecision),
      },
      completed:
        onboarding.completed === true ||
        (base.onboarding.completed && onboarding.completed !== false),
    },
    lifecycle: base.lifecycle ?? "active",
    ownerUsername: base.ownerUsername,
    accessRole: base.accessRole,
    version: base.version,
    workspaceId: base.workspaceId,
    createdAt: base.createdAt,
    updatedAt: new Date().toISOString(),
  };
}

function fromRow(row: ProjectHubRow): ProjectHub | null {
  try {
    const parsed = JSON.parse(row.payload) as unknown;
    const hub = normalizeHub(parsed);
    return {
      ...hub,
      lifecycle: row.lifecycle ?? 'active',
      id: row.id,
      name: row.name,
      source: row.source as ProjectHub["source"],
      status: row.status as ProjectHub["status"],
      ownerUsername: row.username,
      version: Math.max(1, Number(row.version) || 1),
      workspaceId: row.workspace_id || "ws_default",
      accessRole: ([
        "sponsor",
        "pm",
        "pmo",
        "sup",
        "lead",
        "contributor",
        "viewer",
      ].includes(row.access_role ?? "")
        ? row.access_role
        : "viewer") as ProjectRole,
      hasDirectAccess: row.direct_access === undefined ? true : Boolean(row.direct_access),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  } catch {
    return null;
  }
}

function boardActionStatus(status: string, progress: number): ProjectAction["status"] {
  return status === "completed" ? "done" : status === "rejected" ? "blocked" : progress > 0 ? "doing" : "todo";
}

function actionFromRow(row: Record<string, unknown>): ProjectAction {
  let metadata: Record<string, unknown> = {};
  try {
    metadata = record(typeof row.metadata === "string" ? JSON.parse(row.metadata) : row.metadata);
  } catch {
    metadata = {};
  }
  const rawStatus = String(row.status || "pending");
  return {
    id: String(row.id || ""),
    version: Math.max(1, Number(row.version) || 1),
    task: String(row.title || ""),
    owner: String(row.assigned_to || ""),
    startDate: text(metadata.startDate, 20),
    dueDate: String(row.due_at || "").slice(0, 10),
    milestoneId: text(metadata.milestoneId, 120),
    dependsOn: list(metadata.dependsOn).map((value) => text(value, 120)).filter(Boolean),
    progress: rawStatus === "completed" ? 100 : Math.max(0, Math.min(100, Number(metadata.progress) || 0)),
    deliverable: String(row.detail || ""),
    status: boardActionStatus(rawStatus, Number(metadata.progress)),
    sourceType: String(row.source_type || "project"),
    sourceId: String(row.source_id || ""),
    itemType: String(row.item_type || "task"),
    priority: String(row.priority || "medium"),
  };
}

function storedHub(hub: ProjectHub) {
  return { ...hub, actions: [] };
}

function actionSyncStatements(db: D1Database, scope: TenantScope, hub: ProjectHub, current: ReadonlyMap<string, ProjectAction>, origin: "snapshot" | "board") {
  const statements: D1PreparedStatement[] = [];
  const actor = scope.actorUsername, now = hub.updatedAt;
  const submitted = new Set(hub.actions.map(action => action.id));
  if (submitted.size !== hub.actions.length) throw expectedHttpError("invalid_request");
  for (const action of hub.actions) {
    const previous = current.get(action.id);
    if (action === previous) continue;
    const statusChanged = action.status !== previous?.status;
    const status = action.status === "done" ? "completed" : action.status === "blocked" ? "rejected" : "pending";
    action.status = boardActionStatus(status, action.progress);
    if (!action.owner && action.owner !== previous?.owner) action.owner = actor;
    if (previous) {
      // The board exposes a date and four states. Only write fields actually edited in that projection.
      const changes: string[] = [], values: unknown[] = [];
      const set = (sql: string, value: unknown) => { changes.push(sql); values.push(value); };
      if (action.task !== previous.task) set("title=?", action.task);
      if (action.owner !== previous.owner) set("assigned_to=?", action.owner);
      if (action.deliverable !== previous.deliverable) set("detail=?", action.deliverable);
      if (action.priority !== previous.priority) set("priority=?", action.priority);
      if (action.dueDate !== previous.dueDate) set("due_at=?", action.dueDate);
      if (statusChanged) set("status=?,snoozed_until=''", status);
      const patch: Partial<ProjectAction> = {};
      if (action.milestoneId !== previous.milestoneId) patch.milestoneId = action.milestoneId;
      if (action.startDate !== previous.startDate) patch.startDate = action.startDate;
      if (action.progress !== previous.progress || (previous.status === "done" && statusChanged)) patch.progress = action.progress;
      if (action.dependsOn.length !== previous.dependsOn.length || action.dependsOn.some((id, i) => id !== previous.dependsOn[i])) {
        patch.dependsOn = action.dependsOn;
      }
      if (Object.keys(patch).length) set("metadata=json_patch(metadata,?)", JSON.stringify(patch));
      if (!changes.length) continue;
      statements.push(db.prepare(`UPDATE forge_action_items SET ${changes.join(",")},updated_at=?,version=version+1
        WHERE account_group_id=? AND project_id=? AND id=? AND version=? AND deleted_at='' AND item_type<>'approval'`)
        .bind(...values, now, scope.accountGroupId, hub.id, action.id, previous.version), tenantRequireChanges(db));
      action.version = previous.version! + 1;
      action.dueDate = action.dueDate.slice(0, 10);
      continue;
    }
    action.version = 1;
    action.sourceId ||= hub.id;
    const metadata = JSON.stringify({ projectId: hub.id, milestoneId: action.milestoneId, startDate: action.startDate,
      dependsOn: action.dependsOn, progress: action.progress });
    // A snapshot can already contain finished tasks with no known completion time.
    const timestamps = ["created_at", "updated_at"];
    if (origin === "board" && status === "completed") timestamps.push("completed_at");
    statements.push(db.prepare(`INSERT INTO forge_action_items
      (account_group_id,id,created_by,assigned_to,item_type,project_id,source_type,source_id,title,detail,priority,status,due_at,snoozed_until,deleted_at,metadata,${timestamps.join(",")})
      VALUES (?,?,?,CASE WHEN EXISTS(SELECT 1 FROM project_members m JOIN forge_users u ON lower(u.username)=lower(m.username)
        WHERE m.account_group_id=? AND m.project_id=? AND lower(m.username)=lower(?) AND m.status='active' AND u.status='active'
          AND (u.platform_role='platform_owner' OR EXISTS(SELECT 1 FROM account_group_memberships gm
            WHERE gm.account_group_id=m.account_group_id AND gm.user_id=u.id AND gm.status='active' AND gm.role<>'visitor'))
          AND NOT EXISTS(SELECT 1 FROM forge_credential_reset_requirements r WHERE r.user_id=u.id AND r.resolved_at=''))
        THEN ? ELSE ? END,?,?,?,?,?,?,?,?,?,'','',?,${timestamps.map(() => "?").join(",")})`)
      .bind(scope.accountGroupId, action.id, actor, scope.accountGroupId, hub.id, action.owner, action.owner, actor,
        action.itemType || "task", hub.id, action.sourceType || "project", action.sourceId, action.task,
        action.deliverable, action.priority || "medium", status, action.dueDate, metadata, ...timestamps.map(() => now)),
      tenantRequireChanges(db));
    action.dueDate = action.dueDate.slice(0, 10);
  }
  const removed: string[] = [];
  for (const action of current.values()) {
    if (!submitted.has(action.id) && (action.sourceType === "project" || action.sourceType === "manual")) removed.push(action.id);
  }
  if (removed.length) {
    statements.push(db.prepare(`UPDATE forge_action_items SET deleted_at=?,updated_at=?,version=version+1
      WHERE account_group_id=? AND project_id=? AND source_type IN ('project','manual') AND item_type<>'approval' AND deleted_at=''
        AND id IN(SELECT value FROM json_each(?))`).bind(now, now, scope.accountGroupId, hub.id, JSON.stringify(removed)),
      tenantRequireChanges(db, removed.length));
  }
  return statements;
}

function currentProjectAccessDenied() {
  return new DomainError({
    code: "OPERATIONS_ACCESS_DENIED",
    status: 403,
    publicMessage: "无法访问指定的运营对象。",
    reasonCode: "current_operation_access_denied",
  });
}

export async function runCurrentProjectManagementBatch(
  db: D1Database,
  input: { projectId: string; username: string; role: UserRole; scope: TenantScope; expectedVersion?: number; actionIds?: string[]; checks?: D1PreparedStatement[] },
  statements: D1PreparedStatement[],
) {
  const scope = input.scope;
  const actionIds = [...new Set((input.actionIds ?? []).filter(Boolean))];
  // IDs remain globally unique. This collision-only check never returns foreign row contents.
  const collision = `NOT EXISTS(SELECT 1 FROM forge_action_items a WHERE a.id IN(SELECT value FROM json_each(?))
    AND (a.account_group_id IS NOT ? OR a.project_id<>?))`;
  try {
    return await runTenantTransaction(db, scope, statements, { checks: [
      projectAccessCheck(db, scope, input.projectId, { management: true, expectedVersion: input.expectedVersion }),
      tenantTransactionCheck(db, collision, JSON.stringify(actionIds), scope.accountGroupId, input.projectId),
      ...(input.checks ?? []),
    ] });
  } catch (error) {
    const access = projectAccessPredicate(scope, true);
    const current = await db.prepare(`SELECT p.version FROM project_hubs p
      WHERE p.account_group_id=? AND p.id=? AND p.deleted_at='' AND ${access.sql}`)
      .bind(scope.accountGroupId, input.projectId, ...access.bindings).first<{ version: number }>();
    if (!current) throw currentProjectAccessDenied();
    const safeIds = await db.prepare(`SELECT (${collision}) AS valid`)
      .bind(JSON.stringify(actionIds), scope.accountGroupId, input.projectId).first<{ valid: number }>();
    if (!safeIds?.valid) throw currentProjectAccessDenied();
    if (input.expectedVersion && current.version !== input.expectedVersion) {
      throw new ProjectConflictError(await getProjectHubForManagement(input.username, input.role, input.projectId, scope));
    }
    throw error;
  }
}

type CurrentActionHydration = {
  accessRole: string;
  payload: string;
  version: number;
  actions: ProjectAction[];
};

function legacyActionTransition(payload: string): { actions: ProjectAction[]; clearedPayload: string } | null {
  try {
    const snapshot = record(JSON.parse(payload));
    if (!("actions" in snapshot)) return { actions: [], clearedPayload: payload };
    if (!Array.isArray(snapshot.actions) || snapshot.actions.length > 60) return null;
    const rawActions = snapshot.actions;
    if (!rawActions.length) return { actions: [], clearedPayload: payload };
    const validated: Record<string, unknown>[] = [];
    const actionIds = new Set<string>();
    for (const raw of rawActions) {
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
      const entry = raw as Record<string, unknown>;
      const id = typeof entry.id === "string" ? entry.id.trim() : "";
      const task = typeof entry.task === "string" ? entry.task.trim() : "";
      if (!id || id.length > 120 || !task || task.length > 240 || actionIds.has(id)) return null;
      if (!("owner" in entry) || typeof entry.owner !== "string" || entry.owner.trim().length > 200) return null;
      const itemType = entry.itemType === undefined || entry.itemType === "" ? "task" : entry.itemType;
      const sourceType = entry.sourceType === undefined || entry.sourceType === "" ? "project" : entry.sourceType;
      if (itemType !== "task" || sourceType !== "project") return null;
      actionIds.add(id);
      validated.push({
        ...entry,
        id,
        task,
        owner: entry.owner.trim(),
        itemType,
        sourceType,
      });
    }
    const actions = normalizeHub({ ...snapshot, actions: validated }).actions;
    if (actions.length !== rawActions.length) return null;
    return {
      actions,
      clearedPayload: JSON.stringify({ ...snapshot, actions: [] }),
    };
  } catch {
    return null;
  }
}

async function loadCurrentActionHydration(db: D1Database, scope: TenantScope, projectIds: string[], username: string, privileged: boolean) {
  if (!projectIds.length) return new Map<string, CurrentActionHydration>();
  const guard = tenantMutationGuard(scope);
  const rows = await db.prepare(`SELECT p.id AS authorized_project_id,p.payload AS current_payload,
      p.version AS current_version,COALESCE(m.project_role,'viewer') AS current_access_role,a.*
    FROM project_hubs p LEFT JOIN project_members m ON m.account_group_id=p.account_group_id AND m.project_id=p.id
      AND lower(m.username)=lower(?) AND m.status='active'
    LEFT JOIN forge_action_items a ON a.account_group_id=p.account_group_id AND a.project_id=p.id
      AND a.deleted_at='' AND a.item_type<>'approval'
    WHERE p.account_group_id=? AND p.id IN(SELECT value FROM json_each(?)) AND p.deleted_at=''
      AND (?=1 OR m.username IS NOT NULL) AND ${guard.sql}
    ORDER BY a.due_at,a.created_at`)
    .bind(username, scope.accountGroupId, JSON.stringify(projectIds), privileged ? 1 : 0, ...guard.bindings).all<Record<string, unknown>>();
  const current = new Map<string, CurrentActionHydration>();
  for (const row of rows.results ?? []) {
    const projectId = String(row.authorized_project_id || "");
    if (!projectId) continue;
    const value = current.get(projectId) ?? { accessRole: String(row.current_access_role || "viewer"),
      payload: String(row.current_payload || "{}"), version: Math.max(1, Number(row.current_version) || 1), actions: [] };
    if (row.id) value.actions.push(actionFromRow(row));
    current.set(projectId, value);
  }
  return current;
}

async function normalizeLegacyActionsForCurrentAccess(db: D1Database, input: {
  projectId: string; username: string; privileged: boolean; payload: string; version: number;
  actions: ProjectAction[]; clearedPayload: string; scope: TenantScope;
}) {
  const { scope } = input;
  const now = new Date().toISOString();
  const access = { sql: `(?=1 OR EXISTS(SELECT 1 FROM project_members m WHERE m.account_group_id=p.account_group_id
    AND m.project_id=p.id AND lower(m.username)=lower(?) AND m.status='active'))`,
    bindings: [input.privileged && hasOwnerPermissions(scope.effectiveRole) ? 1 : 0, scope.actorUsername] };
  const checks = [
    tenantTransactionCheck(db, `EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=? AND p.id=?
      AND p.deleted_at='' AND p.payload=? AND p.version=? AND ${access.sql})`,
      scope.accountGroupId, input.projectId, input.payload, input.version, ...access.bindings),
    tenantTransactionCheck(db, "NOT EXISTS(SELECT 1 FROM forge_action_items WHERE id IN(SELECT value FROM json_each(?)))",
      JSON.stringify(input.actions.map(({ id }) => id))),
  ];
  const inserts = input.actions.map((action) => {
    const status = action.status === "done" ? "completed" : action.status === "blocked" ? "rejected" : "pending";
    const metadata = JSON.stringify({ projectId: input.projectId, milestoneId: action.milestoneId,
      startDate: action.startDate, dependsOn: action.dependsOn, progress: action.progress, legacyOwner: action.owner });
    return db.prepare(`INSERT INTO forge_action_items(account_group_id,id,created_by,assigned_to,item_type,project_id,source_type,source_id,
      title,detail,priority,status,due_at,snoozed_until,deleted_at,metadata,created_at,updated_at)
      VALUES(?,?,'',CASE WHEN ?<>'' AND EXISTS(SELECT 1 FROM project_members m JOIN forge_users u ON lower(u.username)=lower(m.username)
        WHERE m.account_group_id=? AND m.project_id=? AND lower(m.username)=lower(?) AND m.status='active' AND u.status='active'
          AND (u.platform_role='platform_owner' OR EXISTS(SELECT 1 FROM account_group_memberships gm WHERE gm.account_group_id=m.account_group_id
            AND gm.user_id=u.id AND gm.status='active' AND gm.role<>'visitor'))
          AND NOT EXISTS(SELECT 1 FROM forge_credential_reset_requirements r WHERE r.user_id=u.id AND r.resolved_at=''))
        THEN ? ELSE '' END,?,?,?,?,?,?,?,?,?,'','',?,?,?)`)
      .bind(scope.accountGroupId, action.id, action.owner, scope.accountGroupId, input.projectId, action.owner, action.owner,
        action.itemType || "task", input.projectId, action.sourceType || "project", action.sourceId || input.projectId,
        action.task, action.deliverable, action.priority || "medium", status, action.dueDate, metadata, now, now);
  });
  try {
    await runTenantTransaction(db, scope, [
      ...inserts,
      db.prepare("UPDATE project_hubs SET payload=? WHERE account_group_id=? AND id=? AND deleted_at='' AND payload=? AND version=?")
        .bind(input.clearedPayload, scope.accountGroupId, input.projectId, input.payload, input.version),
      await prepareTenantUserSummaryInvalidation(db, scope, { projectIds: [input.projectId] }),
    ], { checks, requiredChanges: [...inserts.map((_, index) => index), inserts.length] });
    return true;
  } catch {
    return false;
  }
}

async function hydrateCurrentActions(
  db: D1Database,
  scope: TenantScope,
  hubs: ProjectHub[],
  username: string,
  privileged: boolean,
) {
  if (!hubs.length) return [];
  const projectIds = hubs.map((hub) => hub.id);
  let current = await loadCurrentActionHydration(db, scope, projectIds, username, privileged);
  const failedTransitions = new Set<string>();
  let transitionAttempted = false;
  for (const hub of hubs) {
    const value = current.get(hub.id);
    if (!value) continue;
    const transition = legacyActionTransition(value.payload);
    if (!transition) {
      failedTransitions.add(hub.id);
      continue;
    }
    if (!transition.actions.length) continue;
    transitionAttempted = true;
    if (!await normalizeLegacyActionsForCurrentAccess(db, {
      scope,
      projectId: hub.id,
      username,
      privileged,
      payload: value.payload,
      version: value.version,
      actions: transition.actions,
      clearedPayload: transition.clearedPayload,
    })) {
      failedTransitions.add(hub.id);
    }
  }
  if (transitionAttempted) {
    current = await loadCurrentActionHydration(db, scope, projectIds, username, privileged);
  }
  return hubs.flatMap((hub) => {
    const value = current.get(hub.id);
    if (!value || failedTransitions.has(hub.id)) return [];
    return [{
      ...hub,
      version: value.version,
      accessRole: (privileged ? "pm" : value.accessRole) as ProjectRole,
      hasDirectAccess: true,
      actions: value.actions,
    }];
  });
}

async function projectRows(db: D1Database, scope: TenantScope, options: { id?: string; directOnly?: boolean; ownerOverride?: boolean } = {}) {
  if (scope.effectiveRole === "visitor") return [];
  const privileged = options.ownerOverride !== false && (hasOwnerPermissions(scope.effectiveRole) || scope.platformRole === "platform_owner");
  const guard = tenantMutationGuard(scope);
  const rows = await db.prepare(`SELECT p.*,COALESCE(m.project_role,'viewer') AS access_role,
      CASE WHEN m.username IS NOT NULL THEN 1 ELSE 0 END AS direct_access
    FROM project_hubs p LEFT JOIN project_members m ON m.account_group_id=p.account_group_id AND m.project_id=p.id
      AND lower(m.username)=lower(?) AND m.status='active'
    WHERE p.account_group_id=? AND p.deleted_at='' ${options.id ? "AND p.id=?" : ""}
      ${options.directOnly ? "AND (?=1 OR m.username IS NOT NULL OR lower(p.username)=lower(?))" : ""} AND ${guard.sql}
    ORDER BY p.updated_at DESC ${options.directOnly && !options.id && !privileged ? "LIMIT 80" : ""}`)
    .bind(scope.actorUsername, scope.accountGroupId, ...(options.id ? [options.id] : []),
      ...(options.directOnly ? [privileged ? 1 : 0, scope.actorUsername] : []), ...guard.bindings).all<ProjectHubRow>();
  return (rows.results ?? []).map(fromRow).filter((hub): hub is ProjectHub => Boolean(hub));
}

export async function listProjectHubs(username: string, accountGroup?: AccountGroupContext) {
  const db = getD1();
  if (!db) return [];
  const scope = await projectScope(db, username, accountGroup);
  const hubs = await projectRows(db, scope, { directOnly: true, ownerOverride: false });
  return hydrateCurrentActions(db, scope, hubs, username, false);
}

export async function listReadableProjectHubs(username: string, role: UserRole, accountGroup?: AccountGroupContext) {
  const db = getD1();
  if (!db) return [];
  const scope = await projectScope(db, username, accountGroup, role);
  // Business managers share enterprise-wide project access; members retain their project scope.
  const hubs = await projectRows(db, scope, { directOnly: true });
  const hydrated = new Map((await hydrateCurrentActions(db, scope, hubs, username, hasOwnerPermissions(role))).map((hub) => [hub.id, hub]));
  return hubs.map((hub) => hydrated.get(hub.id) ?? { ...hub, accessRole: "viewer" as const, hasDirectAccess: false, actions: [] });
}

export async function getReadableProjectHub(username: string, role: UserRole, id: string, accountGroup?: AccountGroupContext) {
  const db = getD1();
  if (!db) return null;
  const scope = await projectScope(db, username, accountGroup, role);
  if (!id) return null;
  const hubs = await projectRows(db, scope, { id, directOnly: true });
  return (await hydrateCurrentActions(db, scope, hubs, username, hasOwnerPermissions(role)))[0] ?? null;
}

export async function listProjectHubOptions(username: string, accountGroup?: AccountGroupContext) {
  const db = getD1();
  if (!db) return [];
  const scope = await projectScope(db, username, accountGroup);
  const hubs = await projectRows(db, scope, { directOnly: true });
  return hubs.map((hub) => ({ id: hub.id, name: hub.name, status: hub.status, ownerUsername: hub.ownerUsername,
    milestones: hub.milestones.map(({id,title}) => ({id,title})),
    updatedAt: hub.updatedAt, accessRole: hasOwnerPermissions(scope.effectiveRole) ? "pm" as const : hub.accessRole }));
}

async function createProjectStatements(db: D1Database, scope: TenantScope, hub: ProjectHub) {
  return [
    db.prepare(`INSERT INTO project_hubs(account_group_id,id,username,name,source,status,payload,deleted_at,version,workspace_id,created_at,updated_at)
      VALUES (?,?,?,?,?,?,?,'',1,?,?,?)`)
      .bind(scope.accountGroupId, hub.id, scope.actorUsername, hub.name, hub.source, hub.status,
        JSON.stringify(storedHub(hub)), hub.workspaceId, hub.createdAt, hub.updatedAt),
    tenantRequireChanges(db),
    db.prepare(`INSERT INTO project_members(account_group_id,project_id,username,project_role,status,invited_by,created_at,updated_at)
      VALUES (?,?,?,'pm','active',?,?,?)`).bind(scope.accountGroupId, hub.id, scope.actorUsername, scope.actorUsername, hub.createdAt, hub.updatedAt),
    tenantRequireChanges(db),
    ...actionSyncStatements(db, scope, hub, new Map(), "snapshot"),
    ...tenantActivityStatements(db, scope, { projectId: hub.id, entityType: "project", entityId: hub.id,
      action: "create", summary: `创建项目：${hub.name}`,
      detail: `入口：${hub.source}` })
      .flatMap((statement) => [statement, tenantRequireChanges(db)]),
    await prepareTenantUserSummaryInvalidation(db, scope, { directUsernames: [scope.actorUsername], projectIds: [hub.id] }),
  ];
}

export async function createProjectHub(input: { username: string; source: ProjectHub["source"]; snapshot: unknown; templateId?: string; accountGroup?: AccountGroupContext }) {
  const db = getD1();
  if (!db) throw new Error("项目存储暂时不可用");
  const scope = await projectScope(db, input.username, input.accountGroup);
  if (scope.effectiveRole === "visitor") throw currentProjectAccessDenied();
  const supplied = record(input.snapshot);
  const sourceIds = [...new Set([text(input.templateId, 80), text(supplied.templateId, 80), text(record(supplied.templateSource).id, 80)].filter(Boolean))];
  if (sourceIds.length > 1) throw expectedHttpError("invalid_request");
  const template = sourceIds.length ? await loadTenantTemplate(db, scope, sourceIds[0]) : null;
  if (sourceIds.length && !template) throw currentProjectAccessDenied();
  if (template) assertActiveTemplateType(template.template_type);
  const payload = templateObject(template?.payload);
  const tasks = templateTaskTitles(payload);
  if (tasks.length > 60) throw expectedHttpError("payload_too_large");
  const snapshot = template ? { directCreate: true, workspaceType: "forge", projectName: template.name,
    managementDecision: template.description, templateId: template.id, templateVersion: template.version } : supplied;
  const hub = { ...blankHub(input.source, snapshot), ownerUsername: scope.actorUsername, accessRole: "pm" as const };
  if (template) hub.actions = tasks.map((task) => ({ id: crypto.randomUUID(), task, owner: scope.actorUsername, startDate: "", dueDate: "",
    milestoneId: "", dependsOn: [], progress: 0, deliverable: text(payload.acceptance, 2000), status: "todo" }));
  const files = template ? await prepareTemplateProjectFiles(db, scope, template.id, hub.id) : { statements: [], checks: [], count: 0 };
  const statements = await createProjectStatements(db, scope, hub);
  const fileOffset = statements.length;
  statements.push(...files.statements);
  await runTenantTransaction(db, scope, statements, { checks: [...(template ? [tenantTemplateCheck(db, scope, template)] : []), ...files.checks],
    requiredChanges: files.statements.map((_, index) => fileOffset + index) });
  return hub;
}

export async function prepareProjectHubUpdate(
  db: D1Database, scope: TenantScope, hub: ProjectHub, version: number, current: ReadonlyMap<string, ProjectAction>,
) {
  const saved = { ...hub, version: version + 1 };
  const statements = [
    db.prepare(`UPDATE project_hubs SET name=?,status=?,payload=?,updated_at=?,version=version+1
      WHERE account_group_id=? AND id=? AND version=?`)
      .bind(hub.name, hub.status, JSON.stringify(storedHub(hub)), hub.updatedAt, scope.accountGroupId, hub.id, version),
    tenantRequireChanges(db),
    ...actionSyncStatements(db, scope, saved, current, "board"),
    db.prepare(`INSERT INTO forge_entity_revisions(account_group_id,id,entity_type,entity_id,version,snapshot,change_note,created_by,created_at)
      SELECT ?,?,'project',?,COALESCE(MAX(version),0)+1,?,?,?,? FROM forge_entity_revisions
      WHERE account_group_id=? AND entity_type='project' AND entity_id=?`)
      .bind(scope.accountGroupId, crypto.randomUUID(), hub.id, JSON.stringify(storedHub(saved)), "更新项目与项目任务",
        scope.actorUsername, saved.updatedAt, scope.accountGroupId, hub.id),
    ...tenantActivityStatements(db, scope, { projectId: hub.id, entityType: "project", entityId: hub.id,
      action: "update", summary: `更新项目：${saved.name}`, detail: `状态：${saved.status}` }),
    await prepareTenantUserSummaryInvalidation(db, scope, { projectIds: [hub.id], includePrivileged: true }),
  ];
  return { saved, statements };
}

export async function updateProjectHub(input: {
  username: string; role: UserRole; id: string; value: unknown; expectedVersion?: number; accountGroup?: AccountGroupContext;
}) {
  const db = getD1();
  if (!db) return null;
  const scope = await projectScope(db, input.username, input.accountGroup, input.role);
  const existing = await getProjectHubForManagement(input.username, input.role, input.id, scope);
  if (!existing || !["sponsor", "pm", "pmo"].includes(existing.accessRole)
    || (input.role === "admin" && existing.accessRole !== "pm")) throw currentProjectAccessDenied();
  const current = new Map(existing.actions.map(action => [action.id, action]));
  const hub = normalizeHub(input.value, existing, current);
  const suppliedSource = record(record(input.value).templateSource);
  if (text(suppliedSource.id, 120) && (suppliedSource.id !== existing.templateSource?.id || Number(suppliedSource.version) !== existing.templateSource?.version)) {
    throw expectedHttpError("invalid_request");
  }
  // Only the guarded template upgrade path may change this server-owned provenance.
  hub.templateSource = existing.templateSource;
  if(input.expectedVersion&&input.expectedVersion!==existing.version)throw new ProjectConflictError(existing);
  const additions = hub.actions.filter(action => !current.has(action.id));
  if (additions.length) {
    // A stale draft may outlive the recycle bin. The purge event survives physical deletion.
    const collisions = await db.prepare(`WITH candidates AS (SELECT value AS id FROM json_each(?))
      SELECT id,(account_group_id IS ? AND project_id=? AND deleted_at<>'') AS removed
      FROM forge_action_items WHERE id IN(SELECT id FROM candidates)
      UNION ALL SELECT entity_id,1 FROM forge_activity_events
      WHERE account_group_id=? AND project_id=? AND entity_type='work-item' AND action='purge'
        AND entity_id IN(SELECT id FROM candidates)`)
      .bind(JSON.stringify(additions.map(action => action.id)), scope.accountGroupId, existing.id, scope.accountGroupId, existing.id)
      .all<{ id: string; removed: number }>();
    if (collisions.results.some(row => !row.removed)) throw currentProjectAccessDenied();
    const removed = new Set(collisions.results.map(row => row.id));
    if (removed.size) hub.actions = hub.actions.filter(action => !removed.has(action.id));
    if (additions.length - removed.size > 60) throw expectedHttpError("payload_too_large");
    if (additions.some(action => action.itemType === "approval")) throw expectedHttpError("invalid_request");
  }
  // Accepting a deliverable can advance a task without changing the project's version.
  if (hub.actions.some(action => action.version !== current.get(action.id)?.version)) throw new ProjectConflictError(existing);
  const changedOwners = [...new Set(hub.actions.filter(action => action.owner && current.get(action.id)?.owner !== action.owner)
    .map(action => action.owner.toLowerCase()))];
  const ownerChecks:D1PreparedStatement[]=[];
  for(const owner of changedOwners){
    const predicate=`EXISTS(SELECT 1 FROM (${eligibleProjectMemberSql}) WHERE lower(username)=?)`;
    if(!await db.prepare(`SELECT 1 WHERE ${predicate}`).bind(scope.accountGroupId,input.id,owner).first())throw new DomainError({code:'PROJECT_ASSIGNEE_UNAVAILABLE',status:400,publicMessage:'所选负责人已不在项目中，请重新选择；草稿仍然保留。',reasonCode:'project_assignee_unavailable'});
    ownerChecks.push(tenantTransactionCheck(db,predicate,scope.accountGroupId,input.id,owner));
  }
  const version = Math.max(1, Number(input.expectedVersion) || existing.version);
  const { saved, statements } = await prepareProjectHubUpdate(db, scope, hub, version, current);
  await runCurrentProjectManagementBatch(db, { ...input, scope, projectId: input.id, expectedVersion: version,
    actionIds: saved.actions.map(({ id }) => id),checks:ownerChecks }, statements);
  return saved;
}

export class ProjectConflictError extends Error {
  current: ProjectHub | null;
  constructor(current: ProjectHub | null) {
    super("项目已被其他成员更新。已为你载入最新版本，请确认后再保存。");
    this.name = "ProjectConflictError";
    this.current = current;
  }
}

export async function getProjectHubForUser(username: string, id: string, accountGroup?: AccountGroupContext) {
  const db = getD1();
  if (!db) return null;
  const scope = await projectScope(db, username, accountGroup);
  if (!id) return null;
  const hubs = await projectRows(db, scope, { id, directOnly: true, ownerOverride: false });
  return (await hydrateCurrentActions(db, scope, hubs, username, false))[0] ?? null;
}

export async function getProjectHubForManagement(username: string, role: UserRole, id: string, accountGroup?: AccountGroupContext) {
  return getReadableProjectHub(username, role, id, accountGroup);
}

export async function deleteProjectHub(username: string, role: UserRole, id: string, accountGroup?: AccountGroupContext) {
  const db = getD1();
  if (!db) return false;
  const scope = await projectScope(db, username, accountGroup, role);
  const access = projectAccessPredicate(scope, true, true, true);
  const parent = await db.prepare(`SELECT p.name FROM project_hubs p WHERE p.account_group_id=? AND p.id=?
    AND p.deleted_at='' AND ${access.sql}`).bind(scope.accountGroupId, id, ...access.bindings).first<{ name: string }>();
  if (!parent) return false;
  const now = new Date().toISOString();
  const result = await runTenantTransaction(db, scope, [
    db.prepare(`UPDATE project_hubs AS p SET deleted_at=?,updated_at=?,version=version+1
      WHERE p.account_group_id=? AND p.id=? AND p.deleted_at='' AND ${access.sql}`)
      .bind(now, now, scope.accountGroupId, id, ...access.bindings),
    ...tenantActivityStatements(db, scope, { projectId: id, entityType: "project", entityId: id,
      action: "archive", summary: `项目已移入回收站：${parent.name}`, detail: "相关任务、周期、交付物和资料继续保留，可从回收站恢复。" }),
    await prepareTenantUserSummaryInvalidation(db, scope, { projectIds: [id], includePrivileged: true }),
  ], { requiredChanges: [0] });
  return Number(result[0]?.meta.changes ?? 0) > 0;
}

export async function getProjectDeletionImpact(username: string, role: UserRole, id: string, accountGroup?: AccountGroupContext) {
  const db = getD1();
  if (!db) return null;
  const scope = await projectScope(db, username, accountGroup, role);
  const access = projectAccessPredicate(scope, true);
  const parent = await db.prepare(`SELECT p.id,p.name FROM project_hubs p WHERE p.account_group_id=? AND p.id=?
    AND p.deleted_at='' AND ${access.sql}`).bind(scope.accountGroupId, id, ...access.bindings).first<{ id: string; name: string }>();
  if (!parent) return null;
  const counts = await db.prepare(`SELECT
    (SELECT COUNT(*) FROM forge_action_items WHERE account_group_id=? AND project_id=?) AS tasks,
    (SELECT COUNT(*) FROM forge_cycles WHERE account_group_id=? AND project_id=?) AS cycles,
    (SELECT COUNT(*) FROM project_deliverables WHERE account_group_id=? AND project_id=?) AS deliverables,
    (SELECT COUNT(*) FROM forge_files WHERE account_group_id=? AND project_id=?) AS files,
    (SELECT COUNT(*) FROM project_members WHERE account_group_id=? AND project_id=?) AS members,
    (SELECT COUNT(*) FROM forge_relations WHERE account_group_id=? AND project_id=?) AS relations`)
    .bind(...Array.from({ length: 6 }, () => [scope.accountGroupId, id]).flat()).first<Record<string, number>>();
  return { ...parent, ...counts };
}

export async function canManageArchivedProject(db: D1Database, username: string, role: UserRole, id: string, accountGroup?: AccountGroupContext) {
  const scope = await projectScope(db, username, accountGroup, role);
  const access = projectAccessPredicate(scope, true, true, true);
  return db.prepare(`SELECT p.username,m.project_role FROM project_hubs p
    LEFT JOIN project_members m ON m.account_group_id=p.account_group_id AND m.project_id=p.id
      AND lower(m.username)=lower(?) AND m.status='active'
    WHERE p.account_group_id=? AND p.id=? AND p.deleted_at<>'' AND ${access.sql}`)
    .bind(username, scope.accountGroupId, id, ...access.bindings).first<{ username: string; project_role: string | null }>();
}

export async function restoreProjectHub(username: string, role: UserRole, id: string, accountGroup?: AccountGroupContext) {
  const db = getD1();
  if (!db) throw new Error("项目回收站暂时不可用。");
  const scope = await projectScope(db, username, accountGroup, role);
  if (!await canManageArchivedProject(db, username, role, id, scope)) throw expectedHttpError("resource_not_found");
  const result = await runTenantTransaction(db, scope, [
    db.prepare("UPDATE project_hubs SET deleted_at='',updated_at=?,version=version+1 WHERE account_group_id=? AND id=? AND deleted_at<>''")
      .bind(new Date().toISOString(), scope.accountGroupId, id),
    ...tenantActivityStatements(db, scope, { projectId: id, entityType: "project", entityId: id,
      action: "restore", summary: `项目已恢复：${id}`, detail: "从本企业回收站恢复项目。" }),
    lifecycleAudit(db, scope, "restore_recycle", "project", id, { deleted: true }, { deleted: false }),
    await prepareTenantUserSummaryInvalidation(db, scope, { projectIds: [id], includePrivileged: true }),
  ], { requiredChanges: [0, 1, 2, 3], checks: [projectAccessCheck(db, scope, id, { management: true, archived: true })] });
  return Number(result[0]?.meta.changes ?? 0) > 0;
}

export async function purgeProjectHub(username: string, role: UserRole, id: string,
  options: { skipObjectCleanup?: boolean; legacyObjectKeys?: string[]; accountGroup?: AccountGroupContext } = {}) {
  const db = getD1();
  if (!db) throw new Error("项目回收站暂时不可用。");
  const scope = await projectScope(db, username, options.accountGroup, role);
  if (!await canManageArchivedProject(db, username, role, id, scope)) throw expectedHttpError("resource_not_found");
  const keyQuery = `SELECT object_key FROM forge_files WHERE account_group_id=? AND project_id=? AND object_key<>''
    UNION SELECT source_object_key AS object_key FROM project_deliverables WHERE account_group_id=? AND project_id=? AND source_object_key<>''`;
  const keys = (await db.prepare(keyQuery).bind(scope.accountGroupId, id, scope.accountGroupId, id).all<{ object_key: string }>())
    .results?.map(({ object_key }) => object_key) ?? [];
  // Caller-supplied cleanup hints cannot manufacture ownership of an unregistered object.
  if (options.legacyObjectKeys?.some((key) => key && !keys.includes(key))) throw expectedHttpError("state_conflict");
  const claims = await Promise.all(keys.map((objectKey) => prepareTenantFileCompensationUpsert(db, scope,
    { kind: "delete-unregistered-object", objectKey, domain: "project-purge", recordId: id, reasonCode: "project_purge_cleanup" })));
  const followupTables = ["project_stakeholder_plans", "project_stakeholder_tasks", "project_stakeholder_alerts"] as const;
  // These tables were added after the original recycle schema and do not cascade from stakeholders.
  const followupSchema = await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name IN (?,?,?)")
    .bind(...followupTables).all<{ name: string }>();
  const installedFollowups = new Set(followupSchema.results.map(({ name }) => name));
  const statements = [
    await prepareTenantUserSummaryInvalidation(db, scope, { projectIds: [id], includePrivileged: true }),
    ...claims.map(({ statement }) => statement),
    lifecycleAudit(db, scope, "purge_recycle", "project", id, { deleted: true }, { purged: true }),
    ...purgeRows(db, scope, "forge_purge_jobs", "entity_type='project' AND entity_id=?", id),
    ...purgeRows(db, scope, "forge_entity_revisions", `
      (entity_type='project' AND entity_id=?) OR (entity_type='work-item' AND entity_id IN(
        SELECT id FROM forge_action_items WHERE account_group_id=? AND project_id=?)) OR (entity_type='cycle' AND entity_id IN(
        SELECT id FROM forge_cycles WHERE account_group_id=? AND project_id=?)) OR (entity_type='file' AND entity_id IN(
        SELECT id FROM forge_files WHERE account_group_id=? AND project_id=?))`, id, scope.accountGroupId, id, scope.accountGroupId, id, scope.accountGroupId, id),
    ...purgeRows(db, scope, "forge_cycle_occurrence_keys", "cycle_id IN(SELECT id FROM forge_cycles WHERE account_group_id=? AND project_id=?)", scope.accountGroupId, id),
    ...purgeRows(db, scope, "compensation_runs", "model_id IN(SELECT id FROM compensation_models WHERE account_group_id=? AND project_id=?)", scope.accountGroupId, id),
    ...purgeRows(db, scope, "forge_event_deliveries", "event_id IN(SELECT event_id FROM forge_event_outbox WHERE account_group_id=? AND project_id=?)", scope.accountGroupId, id),
    ...purgeRows(db, scope, "forge_relations", "project_id=? OR (to_type='project' AND to_id=?) OR (from_type='project' AND from_id=?)", id, id, id),
    ...purgeRows(db, scope, "forge_import_batches", "target_id=?", id),
    ...followupTables.filter((table) => installedFollowups.has(table))
      .flatMap((table) => purgeRows(db, scope, table, "project_id=?", id)),
    // Closed internal list: every delete retains the explicit group predicate.
    ...(["compensation_models", "forge_automation_runs", "forge_automation_rules", "forge_activity_tombstones", "forge_event_outbox",
      "forge_activity_events", "project_notifications", "project_feedback", "knowledge_usage_events", "forge_approvals",
      "forge_ai_runs", "forge_action_items", "forge_cycles", "forge_files", "project_deliverables", "project_members"] as const)
      .flatMap((table) => purgeRows(db, scope, table, "project_id=?", id)),
    db.prepare("DELETE FROM project_hubs WHERE account_group_id=? AND id=? AND deleted_at<>''").bind(scope.accountGroupId, id),
  ];
  await runTenantTransaction(db, scope, statements, { requiredChanges: [...claims.map((_, i) => i + 1), claims.length + 1, statements.length - 1],
    checks: [projectAccessCheck(db, scope, id, { management: true, archived: true }),
      tenantTransactionCheck(db, `NOT EXISTS(SELECT 1 FROM (${keyQuery}) current WHERE current.object_key NOT IN(SELECT value FROM json_each(?)))`,
        scope.accountGroupId, id, scope.accountGroupId, id, JSON.stringify(keys))] });
  const bucket = (env as { FILES?: R2Bucket }).FILES;
  if (bucket && !options.skipObjectCleanup) {
    try { await processTenantFileCompensationsForRecord(db, bucket, scope, "project-purge", id); }
    catch { /* Metadata already committed; the durable scoped claims remain available to the cleanup worker. */ }
  }
  return true;
}

/** Shared metadata is discoverable only within the selected enterprise; action details require current access. */
export async function listCurrentOperationProjectCatalog(username: string, role: UserRole, accountGroup?: AccountGroupContext) {
  const db = getD1();
  if (!db) return [];
  const scope = await projectScope(db, username, accountGroup, role);
  const hubs = await projectRows(db, scope);
  const hydrated = new Map((await hydrateCurrentActions(db, scope, hubs, username, hasOwnerPermissions(role))).map((hub) => [hub.id, hub]));
  return hubs.map((hub) => hydrated.get(hub.id) ?? { ...hub, accessRole: "viewer" as const, hasDirectAccess: false, actions: [] });
}
