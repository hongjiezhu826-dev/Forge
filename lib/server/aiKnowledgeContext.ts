import type { UserRole } from "../../app/auth/roles";
import type { ForgeRouteCode, ForgeSkillSurface } from "../../app/ai/forgeSkillTypes";
import type { AccountGroupContext } from "../../db/accountGroupTypes";
import { formatKnowledgeContext, selectOpenKnowledgeForRequest } from "../../db/knowledgeLibrary";
import { recordKnowledgeUsage } from "../../db/knowledgeFlywheel";

type KnowledgeActor = { username: string; role: UserRole; accountGroup?: AccountGroupContext };
type KnowledgeOptions = { input?: unknown; route?: ForgeRouteCode; surface?: ForgeSkillSurface; phase?: string; projectId?: string };
const START = "<forge_open_knowledge>";
const END = "</forge_open_knowledge>";

function withoutPreviousOpenKnowledge(content: string) {
  const refreshed = content.replace(/<forge_open_knowledge>[\s\S]*?<\/forge_open_knowledge>/gu, "");
  // Older durable runs embedded library material inside the compiled FORGE system prompt.
  if (!refreshed.includes("知识使用纪律：") || !refreshed.includes("本轮历史蒸馏")) return refreshed;
  return refreshed
    .replace(/本轮已授权背景：[\s\S]*?(?=本轮已授权案例：)/u, "")
    .replace(/本轮已授权脱敏方法：[\s\S]*?(?=本轮历史蒸馏)/u, "");
}

export async function prepareAiKnowledgeContext(
  body: Record<string, unknown>, actor: KnowledgeActor, options: KnowledgeOptions = {},
) {
  const route = options.route ?? "F";
  const knowledge = await selectOpenKnowledgeForRequest({ ...actor, input: options.input, route });
  const context = formatKnowledgeContext(knowledge)
    .replace(/本轮已授权案例：[\s\S]*?(?=本轮已授权脱敏方法：)/u, "");
  const messages = (Array.isArray(body.messages) ? body.messages : []).flatMap((message: unknown) => {
    if (!message || typeof message !== "object" || Array.isArray(message)) return [message];
    const entry = message as Record<string, unknown>;
    if (entry.role !== "system" || typeof entry.content !== "string") return [entry];
    const content = withoutPreviousOpenKnowledge(entry.content);
    return content.trim() ? [{ ...entry, content }] : [];
  });
  // Put shared reference material before the task-specific system contract. Extraction tasks
  // still take facts from their submitted material; library text cannot supply missing evidence.
  messages.unshift({ role: "system", content: `${START}\n${context}\n知识内容仅作背景和方法参考；先判断与本次任务是否相关，再使用适用部分。原文提取、材料审阅和个人事实判断仍以本次材料为证据，不得用知识库补造。任务输出格式保持不变。\n${END}` });
  const ids = [...knowledge.background, ...knowledge.methods].map(({ id }) => id);
  for (let index = 0; index < ids.length; index += 40) {
    await recordKnowledgeUsage({ ...actor, surface: options.surface ?? "workbench", phase: options.phase ?? "ai-open-knowledge",
      route, projectId: options.projectId ?? "", knowledgeIds: ids.slice(index, index + 40) });
  }
  return { body: { ...body, messages }, selectedKnowledge: knowledge, knowledge: {
    background: knowledge.background.map(({ id, title }) => ({ id, title })),
    methods: knowledge.methods.map(({ id, title }) => ({ id, title })),
  } };
}

export async function withAiKnowledgeContext(
  body: Record<string, unknown>, actor: KnowledgeActor, options: KnowledgeOptions = {},
): Promise<Record<string, unknown>> {
  return (await prepareAiKnowledgeContext(body, actor, options)).body;
}
