import type { RecruitmentRepository, RecruitmentWorkspaceOptions, RecruitmentWorkspaceRows } from "./repository";
import type { RecruitmentScope } from "./repository/core";
import type { RecruitmentActor } from "./types";
import { documentActionHandlers } from "./documents";
import { membershipActionHandlers } from "./memberships";
import { positionActionHandlers } from "./positions";
import { requisitionActionHandlers } from "./requisitions";
import { candidateActionHandlers } from "./candidates";
import { applicationActionHandlers } from "./applications";
import { interviewActionHandlers } from "./interviews";
import { retentionActionHandlers } from "./retention";
import { analysisActionHandlers } from "./analysis";
import type { RecruitmentNamedActionOperations } from "./actionPersistence";

export const RECRUITMENT_ACTIONS = [
  "grant_role", "revoke_role",
  "create_position", "update_position", "delete_position",
  "create_requisition", "update_requisition", "transition_requisition",
  "assign", "unassign", "add_participant", "remove_participant", "delete_requisition",
  "create_candidate", "update_candidate", "set_candidate_position_link", "promote_candidate", "archive_candidate", "delete_candidate",
  "create_application", "transition_application", "restore_recycled_application", "delete_application",
  "schedule_interview", "update_interview_meeting_link", "complete_interview", "submit_feedback", "create_decision", "delete_interview",
  "delete_offer_delivery", "restore_recycle_item", "purge_recycle_item",
  "confirm_extraction", "update_document_text", "delete_document", "review_analysis",
] as const;

export type RecruitmentServiceAction = typeof RECRUITMENT_ACTIONS[number];

/**
 * The action service needs only the persistence command.  The optional reads retain
 * the complete repository vocabulary for production handlers without making small
 * deterministic tests fabricate unrelated database methods.
 */
export type RecruitmentActionRepository = Partial<Pick<RecruitmentRepository, "listWorkspaceRows">>;

type Assert<T extends true> = T;
type ForbiddenRepositoryKey = "execute" | "prepare" | "batch" | "database";
export type RecruitmentRepositoryBoundaryAssertions = [
  Assert<Extract<ForbiddenRepositoryKey, keyof RecruitmentRepository> extends never ? true : false>,
  Assert<Extract<ForbiddenRepositoryKey, keyof RecruitmentActionRepository> extends never ? true : false>,
];

export type RecruitmentActionContext = {
  actor: RecruitmentActor;
  action: RecruitmentServiceAction;
  input: Record<string, unknown>;
  occurredAt: string;
  auditId: string;
  repository: RecruitmentActionRepository;
};

export type RecruitmentActionHandler = (context: RecruitmentActionContext) => Promise<Record<string, unknown>>;
export type RecruitmentActionHandlers = Record<RecruitmentServiceAction, RecruitmentActionHandler>;

export type RecruitmentServiceDependencies = {
  repository: RecruitmentActionRepository;
  clock: () => Date;
  idFactory: () => string;
  /** Explicitly composed, authorization-owning action handlers. */
  handlers?: RecruitmentActionHandlers;
  readWorkspace?: (actor: RecruitmentActor, options?: RecruitmentWorkspaceOptions) => Promise<{ scope: RecruitmentScope; rows: RecruitmentWorkspaceRows }>;
  projectWorkspace?: (actor: RecruitmentActor, scope: RecruitmentScope, rows: RecruitmentWorkspaceRows, generatedAt: string) => Record<string, unknown> | Promise<Record<string, unknown>>;
};

export type { RecruitmentWorkspaceOptions } from "./repository";

export type RecruitmentService = {
  getWorkspace(actor: RecruitmentActor, options?: RecruitmentWorkspaceOptions): Promise<Record<string, unknown>>;
  runAction(actor: RecruitmentActor, action: string, input: Record<string, unknown>): Promise<Record<string, unknown>>;
};

function isAction(action: string): action is RecruitmentServiceAction {
  return (RECRUITMENT_ACTIONS as readonly string[]).includes(action);
}

export function createNamedRecruitmentActionHandlers(
  operations: RecruitmentNamedActionOperations,
): RecruitmentActionHandlers {
  return {
    ...membershipActionHandlers(operations),
    ...positionActionHandlers(operations),
    ...requisitionActionHandlers(operations),
    ...candidateActionHandlers(operations),
    ...applicationActionHandlers(operations),
    ...interviewActionHandlers(operations),
    ...retentionActionHandlers(operations),
    ...documentActionHandlers(operations),
    ...analysisActionHandlers(operations),
  };
}

export function createRecruitmentService(dependencies: RecruitmentServiceDependencies): RecruitmentService {
  const handlers = dependencies.handlers;

  return {
    async getWorkspace(actor, options) {
      if (!dependencies.readWorkspace) throw new Error("recruitment_workspace_scope_missing");
      const referenceAt = dependencies.clock().toISOString();
      const { scope, rows } = await dependencies.readWorkspace(actor, options);
      return dependencies.projectWorkspace
        ? dependencies.projectWorkspace(actor, scope, rows, referenceAt)
        : rows;
    },
    async runAction(actor, action, input) {
      if (!isAction(action)) throw new Error("invalid_request");
      if (!handlers) throw new Error("recruitment_action_handlers_missing");
      return handlers[action]({
        actor,
        action,
        input: { ...input },
        occurredAt: dependencies.clock().toISOString(),
        auditId: dependencies.idFactory(),
        repository: dependencies.repository,
      });
    },
  };
}
