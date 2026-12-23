/** Public DTOs only: no storage keys, stable ordinals or server modules. */
export type LensVersion = {
  id: string; taskId: string; sourceName: string; sourceType: string; sourceSize: number;
  createdAt: string; visibleVersion: number; canDecide: boolean;
  acceptanceNote: string; acceptanceStatus: 'pending'|'accepted'|'returned';
};
export type DeliverableGroup = {
  id: string; taskId: string; title: string; revision: number; versions: LensVersion[];
};
export type DeliverableGroupsResponse = {
  groups: DeliverableGroup[]; ungrouped: LensVersion[]; capabilities: {canManage: boolean};
};
export type AcceptanceComment = {
  id: string; groupId: string; sourceDeliverableId: string; content: string;
  author: string; revision: number; createdAt: string;
};
export type AcceptanceNoteSource = {
  originalText: string; decidedBy: string; decidedAt: string; updatedAt: string;
};
export type AcceptanceCommentsResponse = {
  comments: AcceptanceComment[];
  importPreview: {fingerprint: string; source: AcceptanceNoteSource; candidates: string[]; imported: boolean};
  capabilities: {canDecide: boolean};
};
export type AcceptanceChecklistItem = {id: string; text: string; checked: boolean};
export type AcceptanceChecklist = {
  id: string; deliverableId: string; revision: number;
  standardSnapshot: {text: string; taskVersion: number; projectVersion: number};
  items: AcceptanceChecklistItem[]; confirmedBy: string; updatedAt: string;
};
export type AcceptanceChecklistResponse = {
  checklist: AcceptanceChecklist|null; standard: {text: string; taskVersion: number; projectVersion: number}; candidates: string[];
  acceptanceEvents: Array<{id: string; decision: 'accepted'|'returned'; decidedBy: string; decidedAt: string; checklist: AcceptanceChecklist}>;
  capabilities: {canDecide: boolean};
};
