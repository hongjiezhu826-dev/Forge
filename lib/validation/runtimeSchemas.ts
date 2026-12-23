import { z } from "zod";
import type { ProbationCase } from "../probation/types";
import { OFFER_FIELD_KEYS, type FieldKey } from "../recruitmentOffer/contract";
import { DomainError, expectedHttpError } from "../server/httpErrors";

function hasUnsafeKeys(value: unknown): boolean {
  const pending = value && typeof value === "object" ? [value] : [];
  while (pending.length) {
    const object = pending.pop()!;
    for (const [key, child] of Object.entries(object)) {
      if (key === "__proto__" || key === "constructor" || key === "prototype") return true;
      if (child && typeof child === "object") pending.push(child);
    }
  }
  return false;
}

function decodeJson(json: unknown, error: () => DomainError): unknown {
  if (typeof json !== "string") throw error();
  try {
    return JSON.parse(json);
  } catch {
    throw error();
  }
}

function parseWithSchema<T>(schema: z.ZodType<T>, value: unknown, error: () => DomainError): T {
  if (hasUnsafeKeys(value)) throw error();
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw error();
  return parsed.data;
}

const offerValuesSchema = z.partialRecord(z.enum(OFFER_FIELD_KEYS), z.string());

function offerValuesError() {
  return new DomainError({ code: "OFFER_VALUES_INVALID", status: 500,
    publicMessage: "录用通知书字段无法读取，请核对记录后重试。", reasonCode: "offer_values_invalid" });
}

export function validateOfferValues(value: unknown): Partial<Record<FieldKey, string>> {
  return parseWithSchema(offerValuesSchema, value, offerValuesError);
}

export function parseOfferValues(json: unknown) {
  return validateOfferValues(decodeJson(json, offerValuesError));
}

export function serializeOfferValues(value: Partial<Record<FieldKey, string>>) {
  return JSON.stringify(validateOfferValues(value));
}

export const DEFAULT_FEISHU_OFFER_WIDGETS = Object.freeze({
  candidateName: "example_candidateName",
  candidatePhone: "example_candidatePhone",
  positionTitle: "example_positionTitle",
  department: "example_department",
  reportAt: "example_reportAt",
});

export const integrationKeySchema = z.enum(["feishu_offer_approval", "feishu_directory_sync"]);
export type IntegrationKey = z.infer<typeof integrationKeySchema>;
export type FeishuOfferWidgetMap = Record<keyof typeof DEFAULT_FEISHU_OFFER_WIDGETS, string>;

const widgetId = z.string().regex(/^[A-Za-z0-9_-]{1,200}$/u);
const offerWidgetKeys = Object.keys(DEFAULT_FEISHU_OFFER_WIDGETS) as (keyof FeishuOfferWidgetMap)[];
const integrationMappingSchemas: Record<IntegrationKey, z.ZodType<Record<string, string>>> = {
  feishu_offer_approval: z.partialRecord(z.enum(offerWidgetKeys), widgetId).refine((overrides) => {
    const ids = Object.values({ ...DEFAULT_FEISHU_OFFER_WIDGETS, ...overrides });
    return new Set(ids).size === ids.length;
  }),
  feishu_directory_sync: z.partialRecord(z.enum(["hrApp", "webApp", "tenantKey"]), widgetId),
};

function integrationMappingError() {
  return new DomainError({ code: "INTEGRATION_MAPPING_INVALID", status: 500,
    publicMessage: "已保存的飞书控件映射无效，请联系管理员核对配置。", reasonCode: "integration_mapping_invalid" });
}

export function validateFeishuMapping(key: IntegrationKey, value: unknown): Record<string, string> {
  return parseWithSchema(integrationMappingSchemas[key], value, () => expectedHttpError("invalid_request"));
}

export function parseStoredFeishuMapping(key: IntegrationKey, json: string): Record<string, string> {
  return parseWithSchema(integrationMappingSchemas[key], decodeJson(json, integrationMappingError), integrationMappingError);
}

const label = z.string();
const listOfLabels = z.array(label);
const identifier = z.string().min(1);
const positiveInteger = z.number().int().positive();
const nullableVersion = positiveInteger.nullable();
const person = z.strictObject({ id: identifier, name: label });
const receipt = z.strictObject({ userId: identifier, name: label, at: label });
const nullableReceipt = receipt.nullable();
const reviewStage = z.enum(["self", "manager"]);

const goal = z.strictObject({
  id: identifier, title: label, standard: label, dueOn: label,
  kind: z.enum(["quantity", "threshold", "deliverable"]), target: z.number().nullable(),
  unit: label, direction: z.enum(["gte", "lte"]), source: label, period: label.optional(),
  fileIds: listOfLabels, carryIds: listOfLabels,
  roleStandard: z.strictObject({ id: identifier, version: label, orgPositionId: identifier, requirement: label }).optional(),
});

const goalVersion = z.strictObject({
  number: positiveInteger,
  status: z.enum(["draft", "offered", "active", "returned", "withdrawn", "superseded"]),
  items: z.array(goal), reason: label, feedback: label, manager: nullableReceipt, employee: nullableReceipt,
  offeredTo: person.optional(),
  feishuRecipient: z.strictObject({ sourceId: label, tenantKey: label, webApp: label, hrApp: label,
    webOpenId: label, hrOpenId: label, unionId: label, bindingId: label }).optional(),
});

const checkin = z.strictObject({
  id: identifier, version: positiveInteger, goalId: identifier, note: label, amount: z.number().nullable(),
  fileIds: listOfLabels, submitted: receipt, status: z.enum(["pending", "accepted", "supplement"]),
  acceptedAmount: z.number().nullable(), feedback: label, reviewed: nullableReceipt, nextOn: label, previousId: label,
});

const reviewSnapshot = z.strictObject({
  version: positiveInteger, evidenceIds: listOfLabels, started: receipt, selfNote: label, selfBy: nullableReceipt,
  judgments: z.array(z.strictObject({ goalId: identifier, met: z.boolean(), note: label })),
  managerNote: label, managerBy: nullableReceipt, decision: label, rationale: label, effectiveOn: label,
  decided: nullableReceipt, archiveRef: label, recorded: nullableReceipt, received: nullableReceipt,
  selfItems: z.array(z.strictObject({ goalId: identifier, note: label })).optional(),
  supplementTo: reviewStage.optional(),
  manualClosure: z.strictObject({ by: receipt, reason: label, basis: label, deliveryChannel: label.optional(),
    deliveryProofFileIds: listOfLabels.optional() }).optional(),
});

const review = reviewSnapshot.extend({
  history: z.array(z.strictObject({ at: label, to: reviewStage, note: label, by: receipt, dueOn: label,
    review: reviewSnapshot })).optional(),
}).nullable();

const probationTasksSchema = z.array(z.strictObject({ key: label, title: label, assigneeId: label, dueOn: label }));
const probationRecordSchema = z.strictObject({
  id: identifier, employeeId: identifier, employeeName: label, employeeNo: label, department: label, position: label,
  employeeUserId: label, manager: person, hr: person, approver: person.optional(),
  managerAssignment: z.enum(["department", "case"]).optional(),
  goalDelivery: z.enum(["linked", "roster-ready", "needs-review", "unavailable"]).optional(),
  startsOn: label, endsOn: label, checkOn: label,
  stage: z.enum(["goals", "tracking", "self", "manager", "approval", "closing", "archived"]),
  revision: positiveInteger, activeVersion: nullableVersion, pendingVersion: nullableVersion, updatedAt: label.optional(),
  openTasks: probationTasksSchema.optional(),
  outcome: z.strictObject({ met: z.number().int().nonnegative(), evaluated: z.number().int().nonnegative(),
    total: z.number().int().nonnegative() }).optional(),
  versions: z.array(goalVersion), checkins: z.array(checkin), review,
  extensions: z.array(z.strictObject({ previousEndsOn: label, newEndsOn: label, complianceConfirmed: z.boolean(),
    by: receipt, reason: label, review })).optional(),
  events: z.array(z.strictObject({ id: identifier, at: label, actor: person, action: label, note: label,
    version: nullableVersion, internal: z.boolean().optional() })),
});

// 已签目标和回执按原始 JSON 比对，校验通过后保留原对象的字段顺序。
const probationSnapshot = z.custom<z.infer<typeof probationRecordSchema>>((value) => probationRecordSchema.safeParse(value).success);

function probationRecordError() {
  return new DomainError({ code: "PROBATION_RECORD_INVALID", status: 500,
    publicMessage: "试用期档案无法读取，请联系管理员核对记录。", reasonCode: "probation_record_invalid" });
}

export function parseProbationRecord(json: string): ProbationCase {
  const record = parseWithSchema(probationSnapshot, decodeJson(json, probationRecordError), probationRecordError);
  return { ...record, updatedAt: record.updatedAt ?? "" };
}

export function serializeProbationRecord(record: ProbationCase) {
  return JSON.stringify(parseWithSchema(probationSnapshot, record, probationRecordError));
}

export function parseProbationTasks(json: string) {
  return parseWithSchema(probationTasksSchema, decodeJson(json, probationRecordError), probationRecordError);
}

const optionalText = z.string().nullish();
const optionalTextList = z.array(z.string()).nullish();
const optionalNumber = z.number().nullish();

// 生成字段允许省略或留空。只读取各生成类型声明消费的字段。
const qualificationProviderSchemas = {
  standard: z.object({
    jobFamily: optionalText, position: optionalText, version: optionalText,
    levels: z.array(z.object({ level: optionalText, summary: optionalText,
      requirements: z.array(z.object({ id: optionalText, category: optionalText, groupCode: optionalText,
        dimension: optionalText, code: optionalText, name: optionalText, description: optionalText,
        requirement: optionalText })).nullish(),
    })).nullish(),
  }),
  profile: z.object({
    name: optionalText, department: optionalText, position: optionalText, currentJobLevel: optionalText,
    currentLevel: optionalText, targetLevel: optionalText, summary: optionalText, experiences: optionalTextList,
    achievements: optionalTextList, certifications: optionalTextList,
  }),
  review: z.object({
    items: z.array(z.object({ id: optionalText, requirementId: optionalText, category: optionalText,
      dimension: optionalText, requirement: optionalText, score: optionalNumber, maxScore: optionalNumber,
      evidenceState: optionalText, systemStatus: optionalText, finalStatus: optionalText,
      evidence: optionalText, note: optionalText })).nullish(),
    strengths: optionalTextList, gaps: optionalTextList, conclusion: optionalText,
  }),
  idp: z.object({
    strategy: optionalText, strategyLabel: optionalText, currentLevel: optionalText, comparisonLevel: optionalText,
    strategyRationale: optionalText, startDate: optionalText, endDate: optionalText,
    employeeName: optionalText, employeePosition: optionalText, targetLevel: optionalText,
    actions: z.array(z.object({ id: optionalText, gap: optionalText, category: optionalText, title: optionalText,
      owner: optionalText, dueDate: optionalText, completionStandard: optionalText, status: optionalText,
      progress: z.union([z.number(), z.string().refine((value) => Number.isFinite(Number(value)))]).nullish(),
      evidence: optionalText, quarters: z.array(z.object({ quarter: optionalText, milestone: optionalText,
        deliverable: optionalText })).nullish(),
    })).nullish(),
  }),
};

export type QualificationGenerationAction = keyof typeof qualificationProviderSchemas;
const qualificationEnvelopeSchema = z.record(z.string(), z.unknown());

export function qualificationOutputError(
  publicMessage = "AI 服务没有返回完整且可验证的任职资格结构；原始输入与证据已保留。",
) {
  return new DomainError({ code: "AI_PROVIDER_RESPONSE_INVALID", status: 502,
    publicMessage, reasonCode: "qualification_provider_output_invalid" });
}

export function parseQualificationStructuredOutput(action: QualificationGenerationAction, value: unknown): Record<string, unknown> {
  let output = parseWithSchema(qualificationEnvelopeSchema, value, qualificationOutputError);
  for (let depth = 0; depth < 4; depth++) {
    const direct = action === "profile" ? output.profile ?? output.employee : output[action];
    const nested = [direct, output.result, output.data, output.output, output.response, output.candidate]
      .find((item): item is Record<string, unknown> =>
        item !== null && typeof item === "object" && !Array.isArray(item) && Object.keys(item).length > 0);
    if (!nested) break;
    output = nested;
  }
  const parsed = qualificationProviderSchemas[action].safeParse(output);
  if (!parsed.success) throw qualificationOutputError();
  return parsed.data;
}
