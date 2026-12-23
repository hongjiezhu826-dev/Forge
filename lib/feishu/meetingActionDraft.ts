import { expectedHttpError } from '../server/httpErrors';
import type { DocumentSnapshot, MeetingActionDraft } from './meetingContracts';
const invalid = () => expectedHttpError('invalid_request');
function text(value: unknown, max: number, required = false) {
  if (typeof value !== 'string' || value.length > max || (required && !value.trim())) throw invalid();
  return value.trim();
}
export function parseMeetingActionDrafts(value: unknown, source: DocumentSnapshot): MeetingActionDraft[] {
  if (!Array.isArray(value) || value.length > 30) throw invalid();
  return value.map(item => {
    if (!item || typeof item !== 'object' || item.sourceHash !== source.sourceHash || !Array.isArray(item.anchors) || !item.anchors.length || item.anchors.length > 10) throw invalid();
    const anchors = item.anchors.map((anchor: MeetingActionDraft['anchors'][number]) => {
      const block = source.blocks.find(candidate => candidate.blockId === anchor.blockId);
      if (!block || !Number.isInteger(anchor.start) || !Number.isInteger(anchor.end) || anchor.start < 0 || anchor.end <= anchor.start
        || anchor.end > block.text.length || block.text.slice(anchor.start, anchor.end) !== anchor.quote) throw invalid();
      return { blockId: block.blockId, start: anchor.start, end: anchor.end, quote: anchor.quote };
    });
    const evidence = anchors.map((anchor: MeetingActionDraft['anchors'][number]) => anchor.quote).join('\n');
    const dueDate = typeof item.dueDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(item.dueDate) && evidence.includes(item.dueDate)
      && Number.isFinite(Date.parse(item.dueDate)) && new Date(item.dueDate).toISOString().slice(0, 10) === item.dueDate ? item.dueDate : null;
    return { id: crypto.randomUUID(), title: text(item.title, 180, true), detail: text(item.detail, 2000), ownerText: text(item.ownerText, 200),
      dueText: text(item.dueText, 200), dueDate, sourceHash: source.sourceHash, anchors };
  });
}
