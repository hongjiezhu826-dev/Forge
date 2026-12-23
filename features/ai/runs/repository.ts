import type { AiApplyReceiptRef, AiReviewDecision, AiRunRef } from "../runTypes";
import type {
  AiRunActor,
  CreateAiRunInput,
  FinishAiRunInput,
  CreateApplyReceiptInput,
  CompleteApplyReceiptInput,
} from "./types";
import { createQueuedRun, retryRun } from "./queue";
import { claimRun, updateRunProgress, requestRunCancel, finishRun } from "./lifecycle";
import { reviewRun } from "./events";
import {
  recordApplyReceipt,
  listPendingApplyReceipts,
  completeApplyReceipt,
  failApplyReceipt,
} from "./applyReceipts";
import {
  getRunForExecution,
  isRunCancellationRequested,
  listRecoverableRunRefs,
  getUnifiedRun,
  listUnifiedRuns,
} from "./queries";
import { deleteAuthorizedTerminalRun, purgeExpiredAiRuns, clearAuthorizedTerminalRuns } from "./maintenance";

export function createAiRunRepository(database: D1Database) {
  return {
    claimRun: (ref: AiRunRef, leaseToken: string, claimedAt?: string, leaseExpiresAt?: string) =>
      claimRun(database, ref, leaseToken, claimedAt, leaseExpiresAt),
    clearAuthorizedTerminalRuns: (actor: AiRunActor) => clearAuthorizedTerminalRuns(database, actor),
    createQueuedRun: (input: CreateAiRunInput) => createQueuedRun(database, input),
    deleteAuthorizedTerminalRun: (actor: AiRunActor, ref: AiRunRef) =>
      deleteAuthorizedTerminalRun(database, actor, ref),
    finishRun: (ref: AiRunRef, input: FinishAiRunInput) => finishRun(database, ref, input),
    completeApplyReceipt: (receiptId: AiApplyReceiptRef, result: CompleteApplyReceiptInput, completedAt?: string) =>
      completeApplyReceipt(database, receiptId, result, completedAt),
    failApplyReceipt: (receiptId: AiApplyReceiptRef, errorCode: string, failedAt?: string) =>
      failApplyReceipt(database, receiptId, errorCode, failedAt),
    getUnifiedRun: (actor: AiRunActor, ref: AiRunRef) => getUnifiedRun(database, actor, ref),
    getRunForExecution: (ref: AiRunRef) => getRunForExecution(database, ref),
    isCancellationRequested: (ref: AiRunRef, leaseToken?: string) =>
      isRunCancellationRequested(database, ref, leaseToken),
    listPendingApplyReceipts: (limit?: number) => listPendingApplyReceipts(database, limit),
    listRecoverableRunRefs: (before: string, limit?: number) => listRecoverableRunRefs(database, before, limit),
    listUnifiedRuns: (actor: AiRunActor, limit?: number) => listUnifiedRuns(database, actor, limit),
    purgeExpiredAiRuns: (actor: AiRunActor, referenceAt?: string) => purgeExpiredAiRuns(database, actor, referenceAt),
    recordApplyReceipt: (actor: AiRunActor, ref: AiRunRef, input: CreateApplyReceiptInput, createdAt?: string) =>
      recordApplyReceipt(database, actor, ref, input, createdAt),
    requestRunCancel: (actor: AiRunActor, ref: AiRunRef, requestedAt?: string) =>
      requestRunCancel(database, actor, ref, requestedAt),
    retryRun: (actor: AiRunActor, ref: AiRunRef, retriedAt?: string) =>
      retryRun(database, actor, ref, retriedAt),
    reviewRun: (actor: AiRunActor, ref: AiRunRef, decision: AiReviewDecision, note?: string, reviewedAt?: string) =>
      reviewRun(database, actor, ref, decision, note, reviewedAt),
    updateRunProgress: (ref: AiRunRef, leaseToken: string, phase: string, percent: number, heartbeatAt?: string) =>
      updateRunProgress(database, ref, leaseToken, phase, percent, heartbeatAt),
  };
}
