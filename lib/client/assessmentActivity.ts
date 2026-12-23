export const ASSESSMENT_ACTIVITY_EVENT='forge:personal-assessment-activity';
export function notifyAssessmentActivity(){if(typeof window!=='undefined')window.dispatchEvent(new Event(ASSESSMENT_ACTIVITY_EVENT));}
