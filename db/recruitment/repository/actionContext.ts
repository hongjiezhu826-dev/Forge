import { expectedHttpError } from "../../../lib/server/httpErrors";
import type { RecruitmentActor } from "./core";
import { recruitmentAccount, recruitmentAuthorizationSnapshot, recruitmentTenant } from "../tenancy";
import { hasAssignedRecruitmentWorkWithDb, hasRecruitmentWorkbenchAccess } from "../policy";
import {
  type RecruitmentPersistenceAction,
  type RecruitmentRepository,
} from "../repository";

export type RecruitmentActionPersist = (
  action: RecruitmentPersistenceAction,
  input: Record<string, unknown>,
  auditId?: string,
) => Promise<Record<string, unknown>>;

export type RecruitmentActionContext = {
  database: D1Database;
  repository: RecruitmentRepository;
  actor: RecruitmentActor;
  createdAt: string;
  persist: RecruitmentActionPersist;
  authorizationSnapshot: string;
};

export type RecruitmentActionContextDependencies = {
  database: D1Database;
  repository: RecruitmentRepository;
  occurredAt: string;
  idFactory: () => string;
};

export async function assertActiveRecruitmentUser(database: D1Database, username: string, actor: RecruitmentActor) {
  return (await recruitmentAccount(database, actor, username)).username;
}

/** Private action context; callers receive domain handlers rather than D1 access. */
export async function createRecruitmentActionContext(
  dependencies: RecruitmentActionContextDependencies,
  actor: RecruitmentActor,
  action: string,
  auditId: string,
): Promise<RecruitmentActionContext> {
  const scope = await recruitmentTenant(dependencies.database, actor);
  if (actor.role === "visitor" || actor.role === 'department_manager' && action !== 'submit_feedback') throw expectedHttpError("access_denied");
  if (!hasRecruitmentWorkbenchAccess(scope.effectiveRole) && action !== "submit_feedback") {
    if (["create_position","update_position","delete_position","create_requisition","create_candidate","delete_candidate",
      "grant_role","revoke_role","restore_recycle_item","purge_recycle_item"].includes(action)
      || !await hasAssignedRecruitmentWorkWithDb(dependencies.database,scope)) throw expectedHttpError("access_denied");
  }
  const authorizationSnapshot = await recruitmentAuthorizationSnapshot(dependencies.database, scope);
  let useServiceAuditId = true;
  const persist: RecruitmentActionPersist = async (persistenceAction, input, requestedAuditId) => {
    try {
      const nextAuditId = requestedAuditId ?? (useServiceAuditId ? auditId : dependencies.idFactory());
      useServiceAuditId = false;
      return await dependencies.repository.executeAction({
        action: persistenceAction,
        actorUsername: actor.username,
        occurredAt: dependencies.occurredAt,
        auditId: nextAuditId,
        authorizationSnapshot,
        input,
      });
    } catch (error) {
      if (error instanceof Error && error.message === "数据版本冲突，请刷新后重试") {
        throw expectedHttpError("state_conflict");
      }
      throw error;
    }
  };
  return { database: dependencies.database, repository: dependencies.repository, actor, createdAt: dependencies.occurredAt, persist, authorizationSnapshot };
}
