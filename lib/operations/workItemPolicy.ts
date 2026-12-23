export const DEPARTMENT_REVIEW_SOURCE = "talent_department_review";
export const ASSESSMENT_SOURCE = "personal_assessment";
export const ASSESSMENT_PATH = "/profile/assessment";
export const TALENT_ASSESSMENT_PATH = "/talent-assessment";
export const DIRECTORY_ASSESSMENT_PREFIX = "assessment-directory:";
export const OFFER_APPROVAL_SOURCE = "recruitment_offer_approval";
export const OFFER_SEND_SOURCE = "recruitment_offer_send";
export const OFFER_REVISION_SOURCE = "recruitment_offer_revision";

export const offerDeliveryWorkItemSources = [
  OFFER_APPROVAL_SOURCE,
  OFFER_SEND_SOURCE,
  OFFER_REVISION_SOURCE,
] as const;

export const workflowWorkItemSources = [
  "qualification_review_assignment",
  "qualification_review_synthesis",
  "qualification_review_decision",
  DEPARTMENT_REVIEW_SOURCE,
  ASSESSMENT_SOURCE,
  ...offerDeliveryWorkItemSources,
] as const;

export function isWorkflowWorkItem(source: string) {
  return workflowWorkItemSources.some(itemSource => itemSource === source);
}

export function isOfferDeliveryWorkItem(source: string) {
  return offerDeliveryWorkItemSources.some(itemSource => itemSource === source);
}

export function isProjectedWorkItem(source: string, id: string) {
  return source === DEPARTMENT_REVIEW_SOURCE || isOfferDeliveryWorkItem(source)
    || (source === ASSESSMENT_SOURCE && id.startsWith(DIRECTORY_ASSESSMENT_PREFIX));
}
