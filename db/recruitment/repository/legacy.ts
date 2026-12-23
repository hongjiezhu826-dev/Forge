import { hasOwnerPermissions } from "../../../app/auth/roles";
import { createRecruitmentAnalysisRepository } from "./analysis";
import {
  analysisPublic,
  applicationFor,
  applicationPublic,
  array,
  audit,
  canAccessApplication,
  canAccessRequisition,
  canEditRequisition,
  canExecuteApplication,
  candidatePublic,
  decimal,
  digest,
  documentPublic,
  feedbackPublic,
  id,
  integer,
  interviewPublic,
  json,
  now,
  object,
  parse,
  ready,
  requisitionFor,
  requisitionPublic,
  text,
  type RecruitmentActor,
} from "./core";
import { createRecruitmentDocumentsRepository } from "./documents";
import { createRecruitmentLegacyMigrationRepository } from "./legacyMigration";
import { createRecruitmentInboxRepository } from "./inbox";
import {
  canAccessAnalysis,
  canWriteAnalysis,
} from "./recycle";

export type { RecruitmentActor, RecruitmentAnalysisType } from "./core";
export {
  APPLICATION_TRANSITIONS,
  REQUISITION_TRANSITIONS,
  listRecruitmentMembershipsForGovernance,
  revokeRecruitmentMembershipsForGlobalRole,
} from "./core";

export async function importApprovedInboxCandidate(
  actor: RecruitmentActor,
  input: Parameters<typeof recruitmentInboxPersistence.importApprovedInboxCandidate>[1],
) {
  return recruitmentInboxPersistence.importApprovedInboxCandidate(actor, input);
}


export function createBoundRecruitmentDocumentPersistence(
  database: D1Database,
  occurredAt: string,
  idFactory: () => string,
) {
  const generatedId = (prefix: string) => `${prefix}-${idFactory()}`;
  return createRecruitmentDocumentsRepository({
    ready: async () => database,
    text,
    decimal,
    object,
    parse,
    json,
    now: () => occurredAt,
    id: generatedId,
    documentPublic,
    requisitionFor,
    applicationFor,
    canAccessRequisition,
    canAccessApplication,
    canAccessAnalysis,
    canEditRequisition,
    canExecuteApplication,
    hasOwnerPermissions,
  });
}

// Composition root for the named document repository. It deliberately remains
// private to the repository domain; services receive only its semantic methods.
export const recruitmentDocumentPersistence = createRecruitmentDocumentsRepository({
  ready,
  text,
  decimal,
  object,
  parse,
  json,
  now,
  id,
  documentPublic,
  requisitionFor,
  applicationFor,
  canAccessRequisition,
  canAccessApplication,
  canAccessAnalysis,
  canEditRequisition,
  canExecuteApplication,
  hasOwnerPermissions,
});

export const recruitmentAnalysisPersistence = createRecruitmentAnalysisRepository({
  ready,
  text,
  integer,
  decimal,
  object,
  parse,
  json,
  now,
  id,
  audit,
  canAccessAnalysis,
  canWriteAnalysis,
  getRecruitmentDocument: recruitmentDocumentPersistence.getRecruitmentDocument,
  applicationFor,
  requisitionFor,
  requisitionPublic,
  candidatePublic,
  applicationPublic,
  interviewPublic,
  feedbackPublic,
  analysisPublic,
  hasOwnerPermissions,
});

export const recruitmentLegacyMigrationPersistence = createRecruitmentLegacyMigrationRepository({
  ready,
  hasOwnerPermissions,
  id,
  now,
  text,
  integer,
  decimal,
  object,
  array,
  parse,
  json,
  digest,
  audit,
});

const recruitmentInboxPersistence = createRecruitmentInboxRepository();

export async function registerRecruitmentDocument(
  actor: RecruitmentActor,
  input: Parameters<typeof recruitmentDocumentPersistence.registerRecruitmentDocument>[1],
) {
  return recruitmentDocumentPersistence.registerRecruitmentDocument(actor, input);
}

export async function getRecruitmentDocument(actor: RecruitmentActor, documentId: string) {
  return recruitmentDocumentPersistence.getRecruitmentDocument(actor, documentId);
}

export async function getRecruitmentDocumentAnalysisTarget(actor: RecruitmentActor, documentId: string) {
  return recruitmentDocumentPersistence.getRecruitmentDocumentAnalysisTarget(actor, documentId);
}

export async function updateRecruitmentDocument(
  actor: RecruitmentActor,
  documentId: string,
  input: Parameters<typeof recruitmentDocumentPersistence.updateRecruitmentDocument>[2],
) {
  return recruitmentDocumentPersistence.updateRecruitmentDocument(actor, documentId, input);
}

export async function confirmDocumentExtraction(
  actor: RecruitmentActor,
  documentId: string,
  confirmedFields: Record<string, unknown>,
) {
  return recruitmentDocumentPersistence.confirmDocumentExtraction(actor, documentId, confirmedFields);
}

export async function deleteRecruitmentDocument(actor: RecruitmentActor, documentId: string) {
  return recruitmentDocumentPersistence.deleteRecruitmentDocument(actor, documentId);
}


export async function startRecruitmentAnalysis(
  actor: RecruitmentActor,
  input: Parameters<typeof recruitmentAnalysisPersistence.startRecruitmentAnalysis>[1],
) {
  return recruitmentAnalysisPersistence.startRecruitmentAnalysis(actor, input);
}

export async function updateRecruitmentAnalysisProgress(
  actor: RecruitmentActor,
  runId: string,
  phase: string,
  percent: number,
) {
  return recruitmentAnalysisPersistence.updateRecruitmentAnalysisProgress(actor, runId, phase, percent);
}

export async function cancelRecruitmentAnalysis(actor: RecruitmentActor, runId: string) {
  return recruitmentAnalysisPersistence.cancelRecruitmentAnalysis(actor, runId);
}

export async function finishRecruitmentAnalysis(
  actor: RecruitmentActor,
  runId: string,
  status: Parameters<typeof recruitmentAnalysisPersistence.finishRecruitmentAnalysis>[2],
  output: Parameters<typeof recruitmentAnalysisPersistence.finishRecruitmentAnalysis>[3],
  errorMessage: Parameters<typeof recruitmentAnalysisPersistence.finishRecruitmentAnalysis>[4] = "",
) {
  return recruitmentAnalysisPersistence.finishRecruitmentAnalysis(actor, runId, status, output, errorMessage);
}

export async function applyCandidateAiAutofill(
  actor: RecruitmentActor,
  candidateId: string,
  fields: Record<string, unknown>,
  analysisId: string,
  expectedVersion: number,
) {
  return recruitmentAnalysisPersistence.applyCandidateAiAutofill(actor, candidateId, fields, analysisId, expectedVersion);
}

export async function getRecruitmentAnalysisContext(actor: RecruitmentActor, input: Record<string, unknown>) {
  return recruitmentAnalysisPersistence.getRecruitmentAnalysisContext(actor, input);
}


export async function migrateLegacyRecruitment(actor: RecruitmentActor) {
  return recruitmentLegacyMigrationPersistence.migrateLegacyRecruitment(actor);
}
