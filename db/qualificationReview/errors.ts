import { DomainError } from "../../lib/server/httpErrors";

const REVIEW_REJECTED_CODE = "QUALIFICATION_REVIEW_REJECTED";

export function qualificationReviewError(publicMessage: string, status = 400): DomainError {
  return new DomainError({
    code: REVIEW_REJECTED_CODE,
    status,
    publicMessage,
    reasonCode: "qualification_review_rejected",
  });
}

export function isQualificationReviewError(error: unknown): error is DomainError {
  return error instanceof DomainError && error.code === REVIEW_REJECTED_CODE;
}
