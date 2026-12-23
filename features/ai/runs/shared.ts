import type { AiRunRow } from "../runAdapters";
import type { AiRunRef } from "../runTypes";

export class AiRunRepositoryError extends Error {
  constructor(
    readonly code: "AI_RUN_ACCESS_DENIED" | "AI_RUN_CONFLICT" | "AI_RUN_INVALID" | "AI_RUN_NOT_FOUND",
    message: string,
  ) {
    super(message);
    this.name = "AiRunRepositoryError";
  }
}

export function nowIso(value?: string) {
  if (value && Number.isFinite(Date.parse(value))) return value;
  return new Date().toISOString();
}

export function clip(value: unknown, max = 1_000) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

export function json(value: unknown, max = 350_000) {
  const serialized = JSON.stringify(value ?? {});
  if (serialized.length > max) throw new AiRunRepositoryError("AI_RUN_INVALID", "AI 运行快照超过保存上限。");
  return serialized;
}

export function changes(result: D1Result<unknown> | undefined) {
  // 调用方的主数据变更都使用 RETURNING。D1 元数据还会计入触发器写入。
  return result?.results?.length ?? 0;
}

export function assertRef(ref: AiRunRef) {
  if (!ref.id.trim() || !["generic", "recruitment"].includes(ref.store)) {
    throw new AiRunRepositoryError("AI_RUN_INVALID", "AI 运行引用无效。");
  }
}

export async function rawRun(database: D1Database, ref: AiRunRef) {
  assertRef(ref);
  if (!ref.accountGroupId) throw new AiRunRepositoryError("AI_RUN_ACCESS_DENIED", "AI 运行缺少企业上下文。");
  return ref.store === "generic"
    ? database.prepare("SELECT * FROM forge_ai_runs WHERE account_group_id=? AND id=?").bind(ref.accountGroupId, ref.id).first<AiRunRow>()
    : database.prepare("SELECT * FROM recruitment_ai_analysis_runs WHERE account_group_id=? AND id=?").bind(ref.accountGroupId, ref.id).first<AiRunRow>();
}
