import { namedActionHandler, type RecruitmentNamedActionOperations } from "./actionPersistence";

export function interviewActionHandlers(operations: RecruitmentNamedActionOperations) {
  return {
    schedule_interview: namedActionHandler(operations, "scheduleInterview"), update_interview_meeting_link: namedActionHandler(operations, "updateInterviewMeetingLink"), complete_interview: namedActionHandler(operations, "completeInterview"), submit_feedback: namedActionHandler(operations, "submitFeedback"), create_decision: namedActionHandler(operations, "createDecision"), delete_interview: namedActionHandler(operations, "deleteInterview"),
  };
}
