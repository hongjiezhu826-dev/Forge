export function applicationHref(applicationId: string, firstInterview = false, candidateId?: string) {
  const params = new URLSearchParams({ view: "applications", applicationId });
  if (firstInterview) params.set("action", "schedule-first");
  if (candidateId) params.set("candidateId", candidateId);
  return "/recruitment?" + params;
}

export function interviewHref(applicationId: string, interviewId: string, candidateId?: string) {
  return "/recruitment?" + new URLSearchParams({ view: "interviews", applicationId, interviewId, ...(candidateId && { candidateId }) });
}
