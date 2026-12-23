export type DocumentRef = { kind: 'docx' | 'wiki'; token: string };
export type DocumentBlock = { blockId: string; text: string; start: number; end: number };
export type DocumentSnapshot = { id: string; sourceUrl: string; documentToken: string; wikiToken: string; title: string;
  revision: string; sourceHash: string; blocks: DocumentBlock[]; importedAt: string };
export type MeetingActionDraft = { id: string; title: string; detail: string; ownerText: string; dueText: string;
  dueDate: string | null; sourceHash: string; confirmedAt?: string; confirmedTaskId?: string; priorTaskIds?: string[];
  anchors: Array<{ blockId: string; start: number; end: number; quote: string }> };
export type MeetingExtraction = { id: string; sourceId: string; revision: number; centralRunId: string;
  status: 'queued' | 'running' | 'ready' | 'failed' | 'canceled' | 'superseded'; drafts: MeetingActionDraft[] };
export const MEETING_PROMPT_VERSION = 'feishu-meeting-actions/v1';
export async function meetingDigest(value: unknown) {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(value))))]
    .map(byte => byte.toString(16).padStart(2, '0')).join('');
}
