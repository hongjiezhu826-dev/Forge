export type AssistantQuery = { text: string; projectId?: string };
export type AssistantSource = { id: string; kind: 'task' | 'project' | 'knowledge' | 'task-count'; title: string; excerpt: string; path: string; version: string; observedAt: string };
export type AssistantSourceRef = Omit<AssistantSource, 'excerpt'>;
export type AssistantContext = { sources: AssistantSource[]; omittedCount: number; answerKind?: 'task-count' | 'unsupported-statistics' };
export type AssistantAnswer = { schemaVersion: 'feishu-assistant/v1'; paragraphs: Array<{ text: string; sourceIds: string[] }>; limitations: string[] };
