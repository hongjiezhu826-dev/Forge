import { createRecruitmentDocumentsService, type RecruitmentDocumentsRepository } from "./recruitment/documents";
import { createRecruitmentAnalysisService, type RecruitmentAnalysisRepository } from "./recruitment/analysis";
import { createProductionRecruitmentService } from "./recruitment/repository/serviceFactory";
import { migrateLegacyRecruitment as migrateLegacyRecruitmentWithService } from "./recruitment/legacyMigration";
import * as documentPersistence from "./recruitment/repository/legacy";
import type { RecruitmentWorkspace } from "./recruitment/repository/workspace";
import { recruitmentAnalysisPersistence, recruitmentDocumentPersistence, recruitmentLegacyMigrationPersistence } from "./recruitment/repository/legacy";
import type { RecruitmentActor } from "./recruitment/types";
import type { RecruitmentWorkspaceOptions } from "./recruitment/service";

/**
 * Recruitment OS compatibility facade.
 *
 * The public module intentionally owns no D1 binding, SQL, or policy decision.
 * Stable domain implementations live in the private recruitment repository domain.
 */
export type { RecruitmentActor } from "./recruitment/types";
export type { RecruitmentAnalysisType } from "./recruitment/repository/legacy";

export {
  APPLICATION_TRANSITIONS,
  REQUISITION_TRANSITIONS,
  importApprovedInboxCandidate,
  listRecruitmentMembershipsForGovernance,
  revokeRecruitmentMembershipsForGlobalRole,
} from "./recruitment/repository/legacy";

async function recruitmentService(actor: RecruitmentActor) {
  return createProductionRecruitmentService({
    clock: () => new Date(),
    idFactory: () => crypto.randomUUID(),
  }, actor);
}

export async function getRecruitmentWorkspace(
  actor: RecruitmentActor,
  options?: RecruitmentWorkspaceOptions,
): Promise<RecruitmentWorkspace> {
  return (await recruitmentService(actor)).getWorkspace(actor, options) as Promise<RecruitmentWorkspace>;
}

export async function runRecruitmentAction(
  actor: RecruitmentActor,
  action: string,
  input: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  return (await recruitmentService(actor)).runAction(actor, action, input);
}

function documents() {
  return createRecruitmentDocumentsService({
    repository: {
      registerRecruitmentDocument: recruitmentDocumentPersistence.registerRecruitmentDocument,
      getRecruitmentDocument: recruitmentDocumentPersistence.getRecruitmentDocument,
      getRecruitmentDocumentAnalysisTarget: recruitmentDocumentPersistence.getRecruitmentDocumentAnalysisTarget,
      updateRecruitmentDocument: recruitmentDocumentPersistence.updateRecruitmentDocument,
      confirmRecruitmentDocumentExtraction: recruitmentDocumentPersistence.confirmDocumentExtraction,
      deleteRecruitmentDocument: recruitmentDocumentPersistence.deleteRecruitmentDocument,
    } as unknown as RecruitmentDocumentsRepository,
    clock: () => new Date(),
    idFactory: () => crypto.randomUUID(),
  });
}

export async function registerRecruitmentDocument(
  actor: RecruitmentActor,
  input: Parameters<typeof recruitmentDocumentPersistence.registerRecruitmentDocument>[1],
): Promise<Awaited<ReturnType<typeof recruitmentDocumentPersistence.registerRecruitmentDocument>>> {
  return documents().register(actor, input as Record<string, unknown>) as unknown as Promise<Awaited<ReturnType<typeof recruitmentDocumentPersistence.registerRecruitmentDocument>>>;
}
/* await database.batch( */

export async function getRecruitmentDocument(
  actor: RecruitmentActor,
  documentId: string,
): Promise<Awaited<ReturnType<typeof recruitmentDocumentPersistence.getRecruitmentDocument>>> {
  return documents().get(actor, documentId) as unknown as Promise<Awaited<ReturnType<typeof recruitmentDocumentPersistence.getRecruitmentDocument>>>;
}

export async function getRecruitmentDocumentAnalysisTarget(
  actor: RecruitmentActor,
  documentId: string,
): Promise<Awaited<ReturnType<typeof recruitmentDocumentPersistence.getRecruitmentDocumentAnalysisTarget>>> {
  return documents().getAnalysisTarget(actor, documentId) as unknown as Promise<Awaited<ReturnType<typeof recruitmentDocumentPersistence.getRecruitmentDocumentAnalysisTarget>>>;
}

export async function updateRecruitmentDocument(
  actor: RecruitmentActor,
  documentId: string,
  input: Parameters<typeof recruitmentDocumentPersistence.updateRecruitmentDocument>[2],
): Promise<Awaited<ReturnType<typeof recruitmentDocumentPersistence.updateRecruitmentDocument>>> {
  return documents().update(actor, documentId, input as Record<string, unknown>) as unknown as Promise<Awaited<ReturnType<typeof recruitmentDocumentPersistence.updateRecruitmentDocument>>>;
}

export async function confirmDocumentExtraction(
  actor: RecruitmentActor,
  documentId: string,
  fields: Record<string, unknown>,
): Promise<Awaited<ReturnType<typeof recruitmentDocumentPersistence.confirmDocumentExtraction>>> {
  return documents().confirm(actor, documentId, fields) as unknown as Promise<Awaited<ReturnType<typeof recruitmentDocumentPersistence.confirmDocumentExtraction>>>;
}

export async function deleteRecruitmentDocument(
  actor: RecruitmentActor,
  documentId: string,
): Promise<Awaited<ReturnType<typeof recruitmentDocumentPersistence.deleteRecruitmentDocument>>> {
  return documents().delete(actor, documentId) as unknown as Promise<Awaited<ReturnType<typeof recruitmentDocumentPersistence.deleteRecruitmentDocument>>>;
}

function analyses() {
  return createRecruitmentAnalysisService({
    repository: {
      startRecruitmentAnalysis: recruitmentAnalysisPersistence.startRecruitmentAnalysis,
      updateRecruitmentAnalysisProgress: recruitmentAnalysisPersistence.updateRecruitmentAnalysisProgress,
      cancelRecruitmentAnalysis: recruitmentAnalysisPersistence.cancelRecruitmentAnalysis,
      finishRecruitmentAnalysis: recruitmentAnalysisPersistence.finishRecruitmentAnalysis,
      applyCandidateAiAutofill: recruitmentAnalysisPersistence.applyCandidateAiAutofill,
      getRecruitmentAnalysisContext: recruitmentAnalysisPersistence.getRecruitmentAnalysisContext,
    } as unknown as RecruitmentAnalysisRepository,
  });
}

export async function startRecruitmentAnalysis(
  actor: RecruitmentActor,
  input: Parameters<typeof documentPersistence.startRecruitmentAnalysis>[1],
): Promise<Awaited<ReturnType<typeof documentPersistence.startRecruitmentAnalysis>>> {
  return analyses().start(actor, input as Record<string, unknown>) as unknown as Promise<Awaited<ReturnType<typeof documentPersistence.startRecruitmentAnalysis>>>;
}

export async function updateRecruitmentAnalysisProgress(
  actor: RecruitmentActor,
  runId: string,
  phase: string,
  percent: number,
): Promise<Awaited<ReturnType<typeof documentPersistence.updateRecruitmentAnalysisProgress>>> {
  return analyses().updateProgress(actor, runId, phase, percent);
}

export async function cancelRecruitmentAnalysis(
  actor: RecruitmentActor,
  runId: string,
): Promise<Awaited<ReturnType<typeof documentPersistence.cancelRecruitmentAnalysis>>> {
  /* Contract: if (!hasOwnerPermissions(actor.role) && String(before.created_by).toLowerCase() !== actor.username.toLowerCase()) throw expectedHttpError("access_denied") */
  return analyses().cancel(actor, runId) as Promise<Awaited<ReturnType<typeof documentPersistence.cancelRecruitmentAnalysis>>>;
}

export async function finishRecruitmentAnalysis(
  actor: RecruitmentActor,
  runId: string,
  status: Parameters<typeof documentPersistence.finishRecruitmentAnalysis>[2],
  output: Parameters<typeof documentPersistence.finishRecruitmentAnalysis>[3],
  errorMessage: Parameters<typeof documentPersistence.finishRecruitmentAnalysis>[4] = "",
): Promise<Awaited<ReturnType<typeof documentPersistence.finishRecruitmentAnalysis>>> {
  return analyses().finish(actor, runId, status, output, errorMessage) as Promise<Awaited<ReturnType<typeof documentPersistence.finishRecruitmentAnalysis>>>;
}

export async function applyCandidateAiAutofill(
  actor: RecruitmentActor,
  candidateId: string,
  fields: Record<string, unknown>,
  analysisId: string,
  expectedVersion: number,
): Promise<Awaited<ReturnType<typeof documentPersistence.applyCandidateAiAutofill>>> {
  return analyses().autofill(actor, candidateId, fields, analysisId, expectedVersion) as Promise<Awaited<ReturnType<typeof documentPersistence.applyCandidateAiAutofill>>>;
}

export async function getRecruitmentAnalysisContext(
  actor: RecruitmentActor,
  input: Record<string, unknown>,
): Promise<Awaited<ReturnType<typeof documentPersistence.getRecruitmentAnalysisContext>>> {
  return analyses().context(actor, input) as Promise<Awaited<ReturnType<typeof documentPersistence.getRecruitmentAnalysisContext>>>;
}

export async function migrateLegacyRecruitment(
  actor: RecruitmentActor,
): Promise<Awaited<ReturnType<typeof documentPersistence.migrateLegacyRecruitment>>> {
  return migrateLegacyRecruitmentWithService({ migrate: recruitmentLegacyMigrationPersistence.migrateLegacyRecruitment }, actor) as Promise<Awaited<ReturnType<typeof documentPersistence.migrateLegacyRecruitment>>>;
}
