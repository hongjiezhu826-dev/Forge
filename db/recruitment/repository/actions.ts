import type { RecruitmentNamedActionOperations } from "../actionPersistence";
import type { RecruitmentActionContext as ServiceActionContext } from "../service";
import type { RecruitmentRepository } from "../repository";
import { reviewRecruitmentAnalysis } from "./analysisActions";
import {
  createRecruitmentActionContext,
  type RecruitmentActionContextDependencies,
} from "./actionContext";
import { runApplicationAction } from "./applicationActions";
import { runCandidateAction } from "./candidateActions";
import { runInterviewAction } from "./interviewActions";
import { createBoundRecruitmentDocumentPersistence } from "./legacy";
import { runMembershipAction } from "./membershipActions";
import { runPositionAction } from "./positionActions";
import { runRequisitionAction } from "./requisitionActions";
import {
  purgeRecruitmentRecycleItem,
  restoreRecruitmentRecycleItem,
  softDelete,
} from "./recycle";

type Input = Record<string, unknown>;
type NamedAction = (context: ServiceActionContext) => Promise<Record<string, unknown>>;
export type RecruitmentNamedActionDependencies = Omit<RecruitmentActionContextDependencies, "occurredAt">;

/** The service command is converted using its injected repository, clock, and IDs. */
export function createRecruitmentNamedActionPersistence(
  dependencies: RecruitmentNamedActionDependencies,
): RecruitmentNamedActionOperations {
  const context = (value: ServiceActionContext) => {
    const repository = value.repository as RecruitmentRepository;
    if (repository !== dependencies.repository) throw new Error("recruitment_action_repository_mismatch");
    return createRecruitmentActionContext({
      ...dependencies,
      repository,
      occurredAt: value.occurredAt,
    }, value.actor, value.action, value.auditId);
  };
  const grantRole: NamedAction = async (value) => runMembershipAction(await context(value), "grant_role", value.input);
  const revokeRole: NamedAction = async (value) => runMembershipAction(await context(value), "revoke_role", value.input);
  const createPosition: NamedAction = async (value) => runPositionAction(await context(value), "create_position", value.input);
  const updatePosition: NamedAction = async (value) => runPositionAction(await context(value), "update_position", value.input);
  const createRequisition: NamedAction = async (value) => runRequisitionAction(await context(value), "create_requisition", value.input);
  const updateRequisition: NamedAction = async (value) => runRequisitionAction(await context(value), "update_requisition", value.input);
  const transitionRequisition: NamedAction = async (value) => runRequisitionAction(await context(value), "transition_requisition", value.input);
  const assign: NamedAction = async (value) => runRequisitionAction(await context(value), "assign", value.input);
  const unassign: NamedAction = async (value) => runRequisitionAction(await context(value), "unassign", value.input);
  const addParticipant: NamedAction = async (value) => runRequisitionAction(await context(value), "add_participant", value.input);
  const removeParticipant: NamedAction = async (value) => runRequisitionAction(await context(value), "remove_participant", value.input);
  const createCandidate: NamedAction = async (value) => runCandidateAction(await context(value), "create_candidate", value.input);
  const updateCandidate: NamedAction = async (value) => runCandidateAction(await context(value), "update_candidate", value.input);
  const setCandidatePositionLink: NamedAction = async (value) => runCandidateAction(await context(value), "set_candidate_position_link", value.input);
  const promoteCandidate: NamedAction = async (value) => runCandidateAction(await context(value), "promote_candidate", value.input);
  const archiveCandidate: NamedAction = async (value) => runCandidateAction(await context(value), "archive_candidate", value.input);
  const createApplication: NamedAction = async (value) => runApplicationAction(await context(value), "create_application", value.input);
  const transitionApplication: NamedAction = async (value) => runApplicationAction(await context(value), "transition_application", value.input);
  const restoreRecycledApplication: NamedAction = async (value) => runApplicationAction(await context(value), "restore_recycled_application", value.input);
  const scheduleInterview: NamedAction = async (value) => runInterviewAction(await context(value), "schedule_interview", value.input);
  const updateInterviewMeetingLink: NamedAction = async (value) => runInterviewAction(await context(value), "update_interview_meeting_link", value.input);
  const completeInterview: NamedAction = async (value) => runInterviewAction(await context(value), "complete_interview", value.input);
  const submitFeedback: NamedAction = async (value) => runInterviewAction(await context(value), "submit_feedback", value.input);
  const createDecision: NamedAction = async (value) => runInterviewAction(await context(value), "create_decision", value.input);
  const reviewAnalysis: NamedAction = async (value) => reviewRecruitmentAnalysis(await context(value), value.input);
  const purgeRecycleItem: NamedAction = async (value) => {
    const action = await context(value);
    return { item: await purgeRecruitmentRecycleItem(action.database, value.actor, {
      recycleId: String(value.input.id ?? "").trim(),
      confirmed: value.input.confirmed === true,
    }, action.createdAt, action.persist) };
  };
  const restoreRecycleItem: NamedAction = async (value) => {
    const action = await context(value);
    return restoreRecruitmentRecycleItem(action.database, value.actor, value.input, action.persist);
  };
  const namedDelete = (actionName: "delete_requisition" | "delete_position" | "delete_candidate" | "delete_application" | "delete_interview" | "delete_offer_delivery"): NamedAction => async (value) => {
    const action = await context(value);
    const documents = createBoundRecruitmentDocumentPersistence(action.database, action.createdAt, dependencies.idFactory);
    return { item: await softDelete(action.database, value.actor, actionName, String(value.input.id ?? ""), action.createdAt, action.persist, documents.getRecruitmentDocument) };
  };
  const confirmExtraction: NamedAction = async (value) => {
    const action = await context(value);
    const documents = createBoundRecruitmentDocumentPersistence(action.database, action.createdAt, dependencies.idFactory);
    return { item: await documents.confirmDocumentExtraction(value.actor, String(value.input.documentId ?? ""), (value.input.confirmedFields ?? {}) as Input) };
  };
  const updateDocumentText: NamedAction = async (value) => {
    const action = await context(value);
    const documents = createBoundRecruitmentDocumentPersistence(action.database, action.createdAt, dependencies.idFactory);
    return { item: await documents.updateRecruitmentDocument(value.actor, String(value.input.id ?? value.input.documentId ?? ""), value.input) };
  };
  const deleteDocument: NamedAction = async (value) => {
    const action = await context(value);
    const documents = createBoundRecruitmentDocumentPersistence(action.database, action.createdAt, dependencies.idFactory);
    return { item: await documents.deleteRecruitmentDocument(value.actor, String(value.input.id ?? value.input.documentId ?? "")) };
  };
  return {
    grantRole, revokeRole,
    createPosition, updatePosition, deletePosition: namedDelete("delete_position"),
    createRequisition, updateRequisition, transitionRequisition,
    assign, unassign, addParticipant, removeParticipant, deleteRequisition: namedDelete("delete_requisition"),
    createCandidate, updateCandidate, setCandidatePositionLink, promoteCandidate, archiveCandidate, deleteCandidate: namedDelete("delete_candidate"),
    createApplication, transitionApplication, restoreRecycledApplication, deleteApplication: namedDelete("delete_application"),
    scheduleInterview, updateInterviewMeetingLink, completeInterview, submitFeedback, createDecision, deleteInterview: namedDelete("delete_interview"),
    deleteOfferDelivery: namedDelete("delete_offer_delivery"), restoreRecycleItem, purgeRecycleItem,
    confirmExtraction, updateDocumentText, deleteDocument, reviewAnalysis,
  };
}
