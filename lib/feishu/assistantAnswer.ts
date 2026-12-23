import type { AssistantAnswer, AssistantSourceRef } from './assistantContracts';

export function deterministicTaskCountAnswer(sources:AssistantSourceRef[]):AssistantAnswer{
  const source=sources[0],version=source&&JSON.parse(source.version);
  if(sources.length!==1||source.kind!=='task-count'||source.id!=='task-count:mine'||!Array.isArray(version)||version.length!==2||!Number.isSafeInteger(version[0])||version[0]<0||version[1]!=='pending')throw new Error('FEISHU_ASSISTANT_COUNT_INVALID');
  return {schemaVersion:'feishu-assistant/v1',paragraphs:[{text:`截至 ${source.observedAt}，你有 ${version[0]} 条待处理待办。`,sourceIds:[source.id]}],limitations:['范围为本人当前有权查看的普通待办，包含待处理、已延后和退回状态；不包含审批、绩效行动及交付物任务。']};
}

export function parseAssistantAnswer(value: unknown, allowed: AssistantSourceRef[]): AssistantAnswer {
  const invalid = (): never => { throw new Error('FEISHU_ASSISTANT_ANSWER_INVALID'); };
  if (!value || typeof value !== 'object' || Array.isArray(value)) return invalid();
  const answer = value as Record<string, unknown>;
  if (answer.schemaVersion !== 'feishu-assistant/v1' || !Array.isArray(answer.paragraphs)
    || answer.paragraphs.length < 1 || answer.paragraphs.length > 6 || !Array.isArray(answer.limitations)
    || answer.limitations.length > 6) return invalid();
  const ids = new Set(allowed.map(source => source.id));
  let count = 0;
  const paragraphs = answer.paragraphs.map((item: unknown) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return invalid();
    const p = item as Record<string, unknown>;
    if (typeof p.text !== 'string' || !p.text.trim() || p.text.length > 600 || !Array.isArray(p.sourceIds)
      || p.sourceIds.length < 1 || p.sourceIds.some(id => typeof id !== 'string' || !ids.has(id))) return invalid();
    count += p.sourceIds.length;
    if (count > 12) return invalid();
    return { text: p.text.trim(), sourceIds: [...new Set(p.sourceIds as string[])] };
  });
  const limitations = answer.limitations.map((text: unknown) => {
    if (typeof text !== 'string' || !text.trim() || text.length > 300) return invalid();
    return text.trim();
  });
  return { schemaVersion: 'feishu-assistant/v1', paragraphs, limitations };
}
