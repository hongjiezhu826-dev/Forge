import type { RecommendationReply } from '../../lib/recruitment/recommendationTypes';

type RecommendationContext = {applicationId:string; candidateId:string; candidateName:string; positionTitle:string};

export function withRecommendationDraft(reply:RecommendationReply, context:RecommendationContext, interviewer:string):RecommendationReply {
  if (reply.decision==='arrange_interview') {
    return {...reply,suggestedInterviewDraft:{...context,interviewerUsernames:[interviewer],availableTime:reply.availableTime}};
  }
  if (reply.decision==='not_suitable' && reply.reason) {
    return {...reply,suggestedRejectDraft:{applicationId:context.applicationId,reason:reply.reason}};
  }
  return reply;
}
