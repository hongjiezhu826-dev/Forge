import type { UserRole } from "../../../app/auth/roles";
import type { AccountGroupContext } from "../../../db/accountGroupTypes";
import type { AiRunError, AiRunRef } from "../runTypes";

export type AiRunActor = Readonly<{
  accountGroup?: AccountGroupContext;
  role: UserRole;
  userId?: string;
  username: string;
}>;

type CommonCreateInput = Readonly<{
  accountGroup?: AccountGroupContext;
  inputSnapshot: unknown;
  model: string;
  now?: string;
  promptVersion: string;
  requestId?: string;
  schemaVersion: string;
  sourceId: string;
  sourcePath: string;
  surface: string;
  username: string;
}>;

export type CreateGenericAiRunInput = CommonCreateInput & Readonly<{
  actorRole?: UserRole;
  projectId?: string;
  retryOf?: AiRunRef;
  store: "generic";
}>;

export type CreateRecruitmentAiRunInput = CommonCreateInput & Readonly<{
  analysisType: string;
  applicationId?: string;
  requisitionId?: string;
  retryOf?: AiRunRef;
  store: "recruitment";
  subjectId: string;
  subjectType: string;
  version: number;
}>;

export type CreateAiRunInput = CreateGenericAiRunInput | CreateRecruitmentAiRunInput;

export type FinishAiRunInput = Readonly<{
  actorUsername?: string;
  authorizationActor?: AiRunActor;
  completedAt?: string;
  error?: AiRunError | null;
  leaseToken?: string;
  outputSnapshot: unknown;
  status: "canceled" | "failed" | "succeeded";
}>;

export type CreateApplyReceiptInput = Readonly<{
  beforeSnapshot: unknown;
  correctionOfReceiptId?: string;
  idempotencyKey: string;
  plannedSnapshot: unknown;
  reviewerUsername: string;
  targetId: string;
  targetType: string;
  targetVersionBefore: number;
}>;

export type CompleteApplyReceiptInput = Readonly<{
  afterSnapshot: unknown;
  auditId: string;
  targetVersionAfter: number;
}>;
