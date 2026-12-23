import { qualificationLevelFrom } from "../../../app/qualification/parameters";
import { completeQualificationCapabilityCodes } from "../../../app/qualification/standardCodes";
import type { QualificationEmployee, QualificationIdp, QualificationReview, QualificationStandard } from "../../../app/qualification/types";
import { parseStructuredJson } from "../../../app/recruitment/structuredAi";
import { AiProviderExecutionError, type AiProviderOutputKind } from "../../../features/ai/surfaceHandlers";
import { DomainError } from "../../server/httpErrors";
import { parseQualificationStructuredOutput, qualificationOutputError } from "../../validation/runtimeSchemas";
import { fallbackIdp, normalizeIdpRecord } from "./idp";
import { normalizeProfileRecord } from "./profile";
import { fallbackReview, normalizeReviewRecord } from "./review";
import { materialList, record, selectedRecord, stableId, stringList, text } from "./shared";
import { normalizeStandardRecord } from "./standards";
import { isGenerateAction, OUTPUT_KIND_BY_ACTION, type GenerateAction, type GeneratedResult } from "./types";
import { assertNormalizedProviderResult, hasProviderSignal } from "./validator";

function providerBaselineFor(action: GenerateAction, input: Record<string, unknown>): GeneratedResult {
  const updatedAt = new Date().toISOString();
  if (action === "standard") {
    const existing = selectedRecord(input, ["standard"], "standards", "standardId");
    const position = text(existing.position ?? input.position ?? input.jobTitle, "待确认岗位", 120);
    const jobFamily = text(existing.jobFamily ?? input.jobFamily, "待确认所属中心/部门", 120);
    return {
      id: text(existing.id ?? input.id, stableId("STD", jobFamily, position), 100),
      jobFamily,
      position,
      version: "V1.0",
      status: "draft",
      levels: [],
      attachments: materialList(input.attachments ?? input.materials),
      updatedAt,
    };
  }
  if (action === "profile") {
    const existing = selectedRecord(input, ["employee", "profile"], "employees", "employeeId");
    const name = text(existing.name ?? input.name, "待确认姓名", 80);
    return {
      ...existing,
      id: text(existing.id ?? input.id, stableId("EMP", name, text(existing.position ?? input.position)), 100),
      name,
      department: text(existing.department ?? input.department, "", 120),
      position: text(existing.position ?? input.position, "", 120),
      currentJobLevel: text(existing.currentJobLevel ?? input.currentJobLevel, "", 40),
      currentLevel: qualificationLevelFrom(existing.currentLevel ?? input.currentLevel),
      targetLevel: qualificationLevelFrom(existing.targetLevel ?? input.targetLevel),
      summary: text(existing.summary ?? input.summary, "", 3_000),
      experiences: stringList(existing.experiences ?? input.experiences, 20, 2_000),
      achievements: stringList(existing.achievements ?? input.achievements, 20, 2_000),
      certifications: stringList(existing.certifications ?? input.certifications, 20, 1_000),
      qualificationHistory: Array.isArray(existing.qualificationHistory)
        ? existing.qualificationHistory as QualificationEmployee["qualificationHistory"]
        : [],
      materials: materialList(existing.materials ?? input.materials ?? input.attachments),
      updatedAt,
    };
  }
  if (action === "review") {
    return fallbackReview(input);
  }
  const fallback = fallbackIdp(input);
  return {
    ...fallback,
    id: text(input.id, fallback.id, 100),
    startDate: text(input.startDate, fallback.startDate, 20),
    endDate: text(input.endDate, fallback.endDate, 20),
  };
}

function normalizeGenerated(action: GenerateAction, value: Record<string, unknown>, fallback: GeneratedResult) {
  if (action === "standard") return normalizeStandardRecord(value, fallback as QualificationStandard);
  if (action === "profile") return normalizeProfileRecord(value, fallback as QualificationEmployee);
  if (action === "review") return normalizeReviewRecord(value, fallback as QualificationReview);
  return normalizeIdpRecord(value, fallback as QualificationIdp);
}

function readProviderJson(content: string): unknown {
  try {
    return JSON.parse(content);
  } catch {
    // 沿用已有的解析器读取代码围栏或模型说明中的 JSON。
    try {
      return parseStructuredJson(content);
    } catch {
      throw qualificationOutputError("AI 服务返回了无法读取的结构化内容；原始输入与证据已保留。");
    }
  }
}

export function parseQualificationProviderOutput(outputKind: AiProviderOutputKind, content: string, payload: unknown) {
  const action = Object.entries(OUTPUT_KIND_BY_ACTION).find(([, kind]) => kind === outputKind)?.[0] ?? "";
  if (!isGenerateAction(action)) throw new Error("任职资格生成的输出类型无效。");
  const input = record(record(payload).input);
  try {
    const generated = parseQualificationStructuredOutput(action, readProviderJson(content));
    if (!hasProviderSignal(action, generated)) {
      throw qualificationOutputError("AI 服务没有返回可用于任职资格候选结果的有效内容；原始输入与证据已保留。");
    }
    const normalized = normalizeGenerated(action, generated, providerBaselineFor(action, input));
    const result = action === "standard"
      ? completeQualificationCapabilityCodes(normalized as QualificationStandard, input.codeReferences)
      : normalized;
    assertNormalizedProviderResult(action, record(result));
    return { action, needsConfirmation: true, result, source: "provider" as const };
  } catch (error) {
    if (error instanceof DomainError && error.code === "AI_PROVIDER_RESPONSE_INVALID") {
      throw new AiProviderExecutionError(error.code, error.publicMessage);
    }
    throw error;
  }
}
