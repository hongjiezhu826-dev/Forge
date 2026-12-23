import type { AccountGroupContext, TenantScope } from "./accountGroupTypes";
import { projectScope } from "./projectTenancy";
import { revalidateTenantScope } from "../app/auth/accountGroupContext";
import { hasOwnerPermissions, type UserRole } from "../app/auth/roles";
import { DomainError } from "../lib/server/httpErrors";
import { readableApprovalIds } from "./approvalReadModels";
import { readableImportIds } from "./operationImportAccess";
import { loadTenantTemplate } from "./templateTenancy";
import { loadTenantFile } from "./operationFileAccess";
import {assertPerformanceWorkItemHandoff,performanceWorkItemGate} from './performance/operationsAccess';

export type OperationResourceKind =
  | "project"
  | "work-item"
  | "template"
  | "cycle"
  | "file"
  | "ai-run"
  | "import"
  | "approval"
  | "revision";

export type OperationAccessAction =
  | "read"
  | "create"
  | "update"
  | "delete"
  | "restore"
  | "materialize"
  | "import"
  | "approve";

export type OperationAccessRequest = {
  accountGroup?: AccountGroupContext;
  actorId: string;
  actorName: string;
  actorRole: UserRole;
  resourceKind: OperationResourceKind;
  resourceId: string;
  action: OperationAccessAction;
};

export type OperationAccessDecision = {
  allowed: boolean;
  projectId: string;
  projectRole: string | null;
  basis: "privileged" | "membership" | "personal" | "shared" | "denied";
};

export type CurrentOperationAccessFacts = {
  projectId: string;
  projectRole: string | null;
  relatedActorNames: string[];
  sharedRead: boolean;
  projectLifecycle: "active" | "deleted" | "missing" | "none";
};

const PROJECT_MANAGER_ROLES = new Set(["sponsor", "pm", "pmo"]);

function denied(facts: Pick<CurrentOperationAccessFacts, "projectId" | "projectRole">): OperationAccessDecision {
  return { allowed: false, projectId: facts.projectId, projectRole: facts.projectRole, basis: "denied" };
}

function isCurrentManager(request: OperationAccessRequest, projectRole: string | null) {
  if (!projectRole) return false;
  if (request.actorRole === "admin") return projectRole === "pm";
  return PROJECT_MANAGER_ROLES.has(projectRole);
}

function membershipCanAct(request: OperationAccessRequest, related: boolean, manager: boolean) {
  if (request.action === "read") {
    return request.resourceKind === "project" || request.resourceKind === "work-item" || request.resourceKind === "cycle";
  }
  if (request.actorRole === "visitor") return false;
  if (request.resourceKind === "project") {
    return ["create", "import"].includes(request.action) || (["delete", "restore", "update"].includes(request.action) && manager);
  }
  if (request.resourceKind === "work-item") {
    if (request.action === "approve") return manager;
    return related || (["delete", "restore"].includes(request.action) && manager);
  }
  if (request.resourceKind === "cycle") return related || manager;
  return related;
}

export function decideCurrentOperationAccess(
  request: OperationAccessRequest,
  facts: CurrentOperationAccessFacts,
): OperationAccessDecision {
  if (!request.actorId.trim() || !request.actorName.trim() || !request.resourceId.trim()) return denied(facts);
  if (facts.projectId) {
    const deletedProjectLifecycleAction = request.resourceKind === "project"
      && facts.projectLifecycle === "deleted"
      && ["delete", "restore"].includes(request.action);
    if (facts.projectLifecycle !== "active" && !deletedProjectLifecycleAction) return denied(facts);
  }
  if (hasOwnerPermissions(request.actorRole)) {
    return { allowed: true, projectId: facts.projectId, projectRole: facts.projectRole, basis: "privileged" };
  }
  const actorName = request.actorName.toLocaleLowerCase();
  const related = facts.relatedActorNames.some((name) => name.toLocaleLowerCase() === actorName);
  if (facts.projectId) {
    if (!facts.projectRole) return denied(facts);
    if (request.action === "read" && (related || facts.sharedRead)) {
      return { allowed: true, projectId: facts.projectId, projectRole: facts.projectRole, basis: "membership" };
    }
    if (membershipCanAct(request, related, isCurrentManager(request, facts.projectRole))) {
      return { allowed: true, projectId: facts.projectId, projectRole: facts.projectRole, basis: "membership" };
    }
    return denied(facts);
  }
  if (related) {
    return { allowed: true, projectId: "", projectRole: null, basis: "personal" };
  }
  if (request.action === "read" && facts.sharedRead) {
    return { allowed: true, projectId: "", projectRole: null, basis: "shared" };
  }
  return denied(facts);
}

function accessDenied() {
  return new DomainError({
    code: "OPERATIONS_ACCESS_DENIED",
    status: 403,
    publicMessage: "无法访问指定的运营对象。",
    reasonCode: "current_operation_access_denied",
  });
}

function actorNames(row: Record<string, unknown>, columns: string[]) {
  return columns.map((column) => String(row[column] || "")).filter(Boolean);
}

async function loadCurrentFacts(
  db: D1Database,
  request: OperationAccessRequest,
  scope: TenantScope,
): Promise<(Omit<CurrentOperationAccessFacts, "projectRole" | "projectLifecycle"> & {
  projectLifecycle?: CurrentOperationAccessFacts["projectLifecycle"];
}) | null> {
  if (request.resourceKind === "project") {
    const row = await db.prepare("SELECT id,deleted_at FROM project_hubs WHERE account_group_id=? AND id=?").bind(scope.accountGroupId, request.resourceId).first<Record<string, unknown>>();
    return row ? {
      projectId: String(row.id),
      relatedActorNames: [],
      sharedRead: true,
      projectLifecycle: String(row.deleted_at || "") ? "deleted" : "active",
    } : null;
  }
  if (request.resourceKind === "work-item") {
    const row = await db.prepare("SELECT project_id,created_by,assigned_to,item_type,source_type,source_id FROM forge_action_items WHERE account_group_id=? AND id=?")
      .bind(scope.accountGroupId, request.resourceId).first<Record<string, unknown>>();
    if (!row) return null;
    if(row.source_type==='performance'){
      if(request.action!=='read')return null;
      const access=performanceWorkItemGate(scope);
      if(!await db.prepare(`SELECT 1 FROM forge_action_items a WHERE a.account_group_id=? AND a.id=? AND ${access.sql}`)
        .bind(scope.accountGroupId,request.resourceId,...access.bindings).first())return null;
    }
    if ((row.item_type === "approval" || row.source_type === "approval") && (request.action !== "read" || row.item_type !== "approval"
      || row.source_type !== "approval" || !(await readableApprovalIds(db, scope, [String(row.source_id)])).has(String(row.source_id)))) return null;
    const columns = request.action === "delete" ? ["created_by"] : ["created_by", "assigned_to"];
    return { projectId: String(row.project_id || ""), relatedActorNames: actorNames(row, columns), sharedRead: true };
  }
  if (request.resourceKind === "template") {
    const row = await loadTenantTemplate(db, scope, request.resourceId, request.action !== "read", request.action !== "read");
    return row ? {
      projectId: "",
      relatedActorNames: actorNames(row, ["owner_username"]),
      sharedRead: String(row.scope) === "shared",
    } : null;
  }
  if (request.resourceKind === "cycle") {
    const row = await db.prepare("SELECT project_id,owner_username FROM forge_cycles WHERE account_group_id=? AND id=?")
      .bind(scope.accountGroupId, request.resourceId).first<Record<string, unknown>>();
    return row ? {
      projectId: String(row.project_id || ""),
      relatedActorNames: actorNames(row, ["owner_username"]),
      sharedRead: true,
    } : null;
  }
  if (request.resourceKind === "file") {
    const row = await loadTenantFile(db, scope, request.resourceId, request.action !== "read");
    return row ? {
      projectId: String(row.project_id || ""),
      relatedActorNames: actorNames(row, ["owner_username"]),
      sharedRead: ["project", "shared"].includes(String(row.visibility)),
    } : null;
  }
  if (request.resourceKind === "ai-run") {
    const row = await db.prepare("SELECT project_id,username FROM forge_ai_runs WHERE account_group_id=? AND id=?")
      .bind(scope.accountGroupId, request.resourceId).first<Record<string, unknown>>();
    return row ? {
      projectId: String(row.project_id || ""),
      relatedActorNames: actorNames(row, ["username"]),
      sharedRead: false,
    } : null;
  }
  if (request.resourceKind === "import") {
    if (request.action !== "read" || !(await readableImportIds(db, scope, [request.resourceId])).has(request.resourceId)) return null;
    const row = await db.prepare("SELECT username,destination,target_id FROM forge_import_batches WHERE account_group_id=? AND id=?")
      .bind(scope.accountGroupId, request.resourceId).first<Record<string, unknown>>();
    if (!row) return null;
    const projectId = ["project-actions", "risk-actions"].includes(String(row.destination))
      ? String(row.target_id || "")
      : "";
    return { projectId, relatedActorNames: actorNames(row, ["username"]), sharedRead: false };
  }
  if (request.resourceKind === "approval") {
    if (!(await readableApprovalIds(db, scope, [request.resourceId])).has(request.resourceId)) return null;
    const row = await db.prepare("SELECT project_id,requester_username,approver_username FROM forge_approvals WHERE account_group_id=? AND id=?")
      .bind(scope.accountGroupId, request.resourceId).first<Record<string, unknown>>();
    if (!row) return null;
    const columns = request.action === "approve" ? ["approver_username"] : ["requester_username", "approver_username"];
    return {
      projectId: String(row.project_id || ""),
      relatedActorNames: actorNames(row, columns),
      sharedRead: false,
    };
  }
  return null;
}

function revisionTargetKind(value: unknown): OperationResourceKind | null {
  const kind = String(value);
  return ["project", "work-item", "template", "cycle", "file", "ai-run", "import", "approval"].includes(kind)
    ? kind as OperationResourceKind
    : null;
}

export async function assertCurrentOperationAccess(
  db: D1Database,
  request: OperationAccessRequest,
): Promise<OperationAccessDecision> {
  const scope = await projectScope(db, request.actorName, request.accountGroup, request.actorRole);
  if (request.actorId !== scope.actorUserId) throw accessDenied();
  if (request.resourceKind === "revision") {
    const revision = await db.prepare("SELECT entity_type,entity_id FROM forge_entity_revisions WHERE account_group_id=? AND id=?")
      .bind(scope.accountGroupId, request.resourceId).first<Record<string, unknown>>();
    const targetKind = revisionTargetKind(revision?.entity_type);
    const targetId = String(revision?.entity_id || "");
    if (!targetKind || !targetId) throw accessDenied();
    return assertCurrentOperationAccess(db, {
      ...request,
      resourceKind: targetKind,
      resourceId: targetId,
      action: request.action === "read" ? "read" : "restore",
    });
  }
  const loaded = await loadCurrentFacts(db, request, scope);
  if (!loaded) throw accessDenied();
  const projectLifecycle = loaded.projectLifecycle ?? (loaded.projectId
    ? (await db.prepare("SELECT deleted_at FROM project_hubs WHERE account_group_id=? AND id=?").bind(scope.accountGroupId, loaded.projectId).first<{ deleted_at: string }>())
    : null);
  const lifecycle = typeof projectLifecycle === "string"
    ? projectLifecycle
    : loaded.projectId
      ? projectLifecycle
        ? String(projectLifecycle.deleted_at || "") ? "deleted" : "active"
        : "missing"
      : "none";
  const membership = loaded.projectId
    ? await db.prepare(`SELECT project_role FROM project_members
        WHERE account_group_id=? AND project_id=? AND lower(username)=lower(?) AND status='active' LIMIT 1`)
      .bind(scope.accountGroupId, loaded.projectId, request.actorName).first<{ project_role: string }>()
    : null;
  const decision = decideCurrentOperationAccess(request, {
    ...loaded,
    projectRole: membership?.project_role ?? null,
    projectLifecycle: lifecycle,
  });
  if (!decision.allowed) throw accessDenied();
  await revalidateTenantScope(db, scope);
  if(request.resourceKind==='work-item'&&request.action==='read'){
    try{await assertPerformanceWorkItemHandoff(db,scope,[request.resourceId]);}
    catch(error){if(error instanceof DomainError&&error.status===409)throw accessDenied();throw error;}
  }
  return decision;
}
