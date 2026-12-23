export const RECOMMENDATION_FIELDS = [
  { key: 'basicSituation', label: '基本情况' },
  { key: 'strengths', label: '优势' },
  { key: 'weaknesses', label: '劣势' },
  { key: 'risks', label: '风险点' },
] as const;

/** Keep the original order for historical snapshots and idempotent legacy requests. */
export const LEGACY_RECOMMENDATION_FIELDS = [
  { key: 'reason', label: '推荐原因' },
  { key: 'basicSituation', label: '基本情况' },
  { key: 'strengths', label: '优势' },
  { key: 'stability', label: '稳定性' },
  { key: 'professionalism', label: '专业性' },
  { key: 'overallAbility', label: '综合能力' },
  { key: 'weaknesses', label: '劣势' },
  { key: 'risks', label: '风险点' },
] as const;

export type RecommendationField = typeof RECOMMENDATION_FIELDS[number]['key'];
export type RecommendationFields = Record<RecommendationField, string>;
export type LegacyRecommendationFields = Partial<Record<'reason' | 'stability' | 'professionalism' | 'overallAbility', string>>;
export type RecommendationReplyDecision = 'arrange_interview' | 'not_suitable';
export type SuggestedInterviewDraft = {applicationId:string; candidateId:string; candidateName:string; positionTitle:string; interviewerUsernames:string[]; availableTime:string};
export type SuggestedRejectDraft = {applicationId:string; reason:string};
export type RecommendationReply = { suggestedInterviewDraft?:SuggestedInterviewDraft; suggestedRejectDraft?:SuggestedRejectDraft; decision: 'pending' | RecommendationReplyDecision; availableTime: string; reason: string; repliedAt: string };
export type RecommendationDepartment = {
  id: string;
  parentId: string;
  name: string;
  sortOrder: number;
};
export type RecommendationRecipient = {
  userId: string;
  username: string;
  displayName: string;
  departmentIds?: string[];
};
export type RecommendationAttachment = {
  documentId: string; originalName: string;
  status: 'pending' | 'sending' | 'sent' | 'failed' | 'skipped' | 'uncertain';
  errorCode: string; sentAt: string;
};
export type RecommendationDelivery = RecommendationRecipient & {
  status: 'pending' | 'sending' | 'sent' | 'failed' | 'skipped' | 'uncertain';
  errorCode: string;
  sentAt: string;
  attachments?: RecommendationAttachment[];
  reply?: RecommendationReply;
  canReply?: boolean;
};
export type RecommendationDetail = RecommendationFields & LegacyRecommendationFields & {
  id: string; applicationId: string; candidateId: string; candidateName: string; positionTitle: string;
  senderUsername: string; senderDisplayName: string; createdAt: string; isSender: boolean;
  canSchedule?: boolean;
  canReject?: boolean;
  applicationVersion?: number;
  applicationStage?: string;
  attachmentMode?: 'link_only' | 'file';
  documents: Array<{ id: string; originalName: string; contentType: string; size: number; downloadPath: string }>;
  recipients: RecommendationDelivery[];
};
