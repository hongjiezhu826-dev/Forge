import type { FieldKey, TemplateKind } from './contract';
export type OfferDeliveryStatus = 'draft' | 'pending_owner' | 'approved' | 'rejected' | 'sending' | 'sent' | 'uncertain' | 'accepted' | 'declined' | 'revoked';
export type OfferDeliveryAction = 'record_offline' | 'prepare' | 'submit' | 'approve' | 'reject' | 'send' | 'revoke';
export type OfferDeliveryInput = {
  action: OfferDeliveryAction; applicationId: string; offerId?: string; expectedVersion?: number;
  templateKind?: TemplateKind; instanceCode?: string; manualValues?: Partial<Record<FieldKey, string>>;
  probationMonths?:number; probationMonthly?:number; regularMonthly?:number; reportAt?:string;
  offlineEvidenceDocId?:string; status?:'sent'|'accepted';
  replyExpiresAt?: string; comment?: string; handoverReason?: string;
};
export type OfferDeliveryView = {
  deliveryMode?:'feishu_native'|'offline_recorded'; offlineEvidenceDocId?:string;
  id: string; applicationId: string; version: number; status: OfferDeliveryStatus; templateKind: TemplateKind;
  candidateName: string; candidateEmail: string; values: Partial<Record<FieldKey, string>>; manualFields: FieldKey[];
  paragraphs: string[]; documentBase64: string; filename: string; documentHash: string; templateVersion: string;
  source: { approvalCode: string; instanceCode: string; approvedAt: string; sourceHash: string };
  issuerUsername: string; offerDeclined:boolean; canPrepareReplacement:boolean; canSubmit: boolean; canApprove: boolean; canSend: boolean; canRevoke: boolean; sentAt: string; respondedAt: string;
  approvalBasis?: 'platform_owner'|'feishu_final_document';
  expiresAt: string; ownerComment: string; invalidReason?: string;
};
export type OfferActionSummary = Pick<OfferDeliveryView,'id'|'version'|'status'|'issuerUsername'|'canSubmit'|'canApprove'|'canSend'|'canRevoke'|'offerDeclined'|'canPrepareReplacement'> & {updatedAt:string; needsRevision?:boolean};
export type PublicOfferView = { companyName: string; candidateName: string; positionTitle: string; reportAt: string;
  status: 'sent' | 'accepted' | 'declined'; expiresAt: string };
export type OfferSourceMatches = { items: Array<{ instanceCode:string;approvalCode:string;approvalName:string;approvedAt:string;candidateName:string;positionTitle:string;values:Partial<Record<FieldKey,string>> }>;scanned:number;truncated:boolean };
