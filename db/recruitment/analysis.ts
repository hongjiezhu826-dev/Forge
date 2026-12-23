import { namedActionHandler, type RecruitmentNamedActionOperations } from "./actionPersistence";
import type { RecruitmentActor } from "./types";

export function analysisActionHandlers(operations: RecruitmentNamedActionOperations) {
  return { review_analysis: namedActionHandler(operations, "reviewAnalysis") };
}

export type RecruitmentAnalysisRepository = {
  startRecruitmentAnalysis(actor: RecruitmentActor, input: Record<string, unknown>): Promise<Record<string, unknown>>;
  updateRecruitmentAnalysisProgress(actor: RecruitmentActor, runId: string, phase: string, percent: number): Promise<boolean>;
  cancelRecruitmentAnalysis(actor: RecruitmentActor, runId: string): Promise<Record<string, unknown> | null>;
  finishRecruitmentAnalysis(actor: RecruitmentActor, runId: string, status: "succeeded" | "failed", output: unknown, errorMessage: string): Promise<Record<string, unknown> | null>;
  applyCandidateAiAutofill(actor: RecruitmentActor, candidateId: string, fields: Record<string, unknown>, analysisId: string, expectedVersion: number): Promise<Record<string, unknown> | null>;
  getRecruitmentAnalysisContext(actor: RecruitmentActor, input: Record<string, unknown>): Promise<Record<string, unknown>>;
};

export function createRecruitmentAnalysisService(dependencies: { repository: RecruitmentAnalysisRepository }) {
  const { repository } = dependencies;
  return {
    start: (actor: RecruitmentActor, input: Record<string, unknown>) => repository.startRecruitmentAnalysis(actor, input),
    updateProgress: (actor: RecruitmentActor, runId: string, phase: string, percent: number) => repository.updateRecruitmentAnalysisProgress(actor, runId, phase, percent),
    cancel: (actor: RecruitmentActor, runId: string) => repository.cancelRecruitmentAnalysis(actor, runId),
    finish: (actor: RecruitmentActor, runId: string, status: "succeeded" | "failed", output: unknown, errorMessage = "") => repository.finishRecruitmentAnalysis(actor, runId, status, output, errorMessage),
    autofill: (actor: RecruitmentActor, candidateId: string, fields: Record<string, unknown>, analysisId: string, expectedVersion: number) => repository.applyCandidateAiAutofill(actor, candidateId, fields, analysisId, expectedVersion),
    context: (actor: RecruitmentActor, input: Record<string, unknown>) => repository.getRecruitmentAnalysisContext(actor, input),
  };
}
