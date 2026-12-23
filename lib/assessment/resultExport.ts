import type {AssessmentAnswers, AssessmentReport} from './contracts';

/**
 * Stored results only. Raw answers are limited to Owner detail and explicit answer
 * exports. Unreadable historical answers are omitted. Analysis prompts stay private.
 */
export type AnswerDeviation={consistent:number;partial:number;opposite:number;score:number|null};
export type AssessmentResultExport={
  deviation?:AnswerDeviation;
  id:string;userId:string;username:string;displayName:string;version:number;instrumentVersion:string;
  model:string;startedAt:string;createdAt:string;completedAt:string;report:AssessmentReport;
  answers?:AssessmentAnswers;
};

export type AssessmentResultSummary=Pick<AssessmentResultExport,'id'|'displayName'|'username'|'completedAt'|'instrumentVersion'>;
