import { describe, expect, it } from "vitest";
import { DomainError } from "../../lib/server/httpErrors";
import {
  DEFAULT_FEISHU_OFFER_WIDGETS,
  parseOfferValues,
  parseProbationRecord,
  parseQualificationStructuredOutput,
  parseStoredFeishuMapping,
  serializeOfferValues,
  serializeProbationRecord,
  validateFeishuMapping,
} from "../../lib/validation/runtimeSchemas";

const signedGoal = {
  title: "交接清单", id: "goal-1", kind: "deliverable", standard: "主管验收", target: null,
  unit: "", direction: "gte", dueOn: "2026-11-27", source: "", fileIds: [], carryIds: [],
};
const approver = { name: "原审批人", id: "user-approver" };
const hr = { id: "user-hr", name: "原经办人" };
const approvedAt = "2026-11-15T08:00:00.000Z";
const legacyRecord = {
  id: "probation-1", employeeId: "employee-1", employeeName: "员工甲", employeeNo: "A1", department: "业务部",
  position: "工程师", employeeUserId: "user-employee", approver, manager: approver, hr, stage: "approval",
  startsOn: "2026-09-01", endsOn: "2026-12-01", checkOn: "", revision: 2,
  activeVersion: 1, pendingVersion: null, updatedAt: approvedAt, review: null, checkins: [], events: [],
  versions: [{ number: 1, status: "active", items: [signedGoal], reason: "", feedback: "",
    manager: { name: approver.name, at: approvedAt, userId: approver.id }, employee: null }],
};

describe("Offer 字段运行时校验", () => {
  it("保留飞书与历史线下通知书的字符串字段及其原有值", () => {
    const values = { candidateName: "员工甲", reportAt: "2026-12-01", probationMonths: "12", probationMonthly: "18000" };
    expect(parseOfferValues(serializeOfferValues(values))).toStrictEqual(values);
    expect(parseOfferValues("{}")).toStrictEqual({});
  });

  it.each([
    "{", "[]", "null", '{"probationMonths":3}', '{"candidateEmail":{"text":"a@example.test"}}',
    '{"unknownControl":"abc"}', '{"__proto__":{"candidateName":"冒用"}}',
  ])("拒绝无效的已存字段 %s", (json) => {
    expect(() => parseOfferValues(json)).toThrowError(DomainError);
    expect(() => parseOfferValues(json)).toThrowError(expect.objectContaining({
      code: "OFFER_VALUES_INVALID", status: 500, reasonCode: "offer_values_invalid",
    }));
  });
});

describe("试用期档案运行时校验", () => {
  it("读取历史审批阶段并保留签批明细的字段顺序", () => {
    const json = JSON.stringify(legacyRecord);
    const parsed = parseProbationRecord(json);
    expect(parsed.stage).toBe("approval");
    expect(parsed.approver).toEqual(approver);
    expect(parsed.managerAssignment).toBeUndefined();
    expect(serializeProbationRecord(parsed)).toBe(json);
  });

  it("读取没有更新时间的旧档案及目前的主管分配方式", () => {
    const old = { ...legacyRecord, updatedAt: undefined, stage: "goals", managerAssignment: "case" };
    expect(parseProbationRecord(JSON.stringify(old)))
      .toMatchObject({ stage: "goals", managerAssignment: "case", updatedAt: "" });
  });

  it.each([
    "{", '{"stage":"tracking"}', JSON.stringify({ ...legacyRecord, stage: "invalid" }),
    JSON.stringify({ ...legacyRecord, versions: [{ ...legacyRecord.versions[0], items: [null] }] }),
    JSON.stringify({ ...legacyRecord, events: [{ id: "event", actor: { id: "user" } }] }),
    JSON.stringify({ ...legacyRecord, hr: JSON.parse('{"id":"user","name":"人力","__proto__":{}}') }),
  ])("拒绝畸形档案及嵌套载荷 %s", (json) => {
    expect(() => parseProbationRecord(json)).toThrowError(expect.objectContaining({
      name: "DomainError", code: "PROBATION_RECORD_INVALID", status: 500, reasonCode: "probation_record_invalid",
    }));
  });
});

describe("飞书控件映射运行时校验", () => {
  it("读取历史空覆盖、部分录用审批覆盖和通讯录映射", () => {
    expect(parseStoredFeishuMapping("feishu_offer_approval", "{}")).toStrictEqual({});
    expect(parseStoredFeishuMapping("feishu_offer_approval", '{"candidateName":"widget_name"}'))
      .toStrictEqual({ candidateName: "widget_name" });
    expect(validateFeishuMapping("feishu_directory_sync", { hrApp: "cli_hr", tenantKey: "tenant-1" }))
      .toStrictEqual({ hrApp: "cli_hr", tenantKey: "tenant-1" });
  });

  it.each([
    [], { hrApp: "cli_hr" }, { candidateName: 42 }, { candidateName: "含空格的 控件" },
    { candidateName: DEFAULT_FEISHU_OFFER_WIDGETS.candidatePhone }, JSON.parse('{"__proto__":{}}'),
  ])("使用 400 拒绝不合法的审批控件覆盖 %j", (mapping) => {
    expect(() => validateFeishuMapping("feishu_offer_approval", mapping)).toThrowError(expect.objectContaining({
      name: "ExpectedHttpError", code: "INVALID_REQUEST", status: 400,
    }));
  });

  it.each(["{", '{"hrApp":[]}', '{"candidatePhone":"widget_phone"}'])("使用 500 报告已存配置损坏 %s", (json) => {
    expect(() => parseStoredFeishuMapping("feishu_directory_sync", json)).toThrowError(expect.objectContaining({
      name: "DomainError", code: "INTEGRATION_MAPPING_INVALID", status: 500,
    }));
  });
});

describe("任职资格 AI 结构化输出运行时校验", () => {
  it("接收四种结果的契约以及已有的嵌套结构和字段别名", () => {
    const standard = { levels: [{ level: "L3", requirements: [{ category: "key-capability", requirement: "按期交付" }] }] };
    const profile = { summary: "完成组织诊断", achievements: ["压缩补员周期"], currentLevel: null };
    const review = { items: [{ id: "REQ-1", evidence: "完成组织诊断", score: null }] };
    const idp = { actions: [{ title: "补齐分析能力", progress: "25", quarters: [{ quarter: "Q1", milestone: "完成调研" }] }] };
    expect(parseQualificationStructuredOutput("standard", { output: { standard } })).toStrictEqual(standard);
    expect(parseQualificationStructuredOutput("profile", { data: { employee: profile } })).toStrictEqual(profile);
    expect(parseQualificationStructuredOutput("review", { review })).toStrictEqual(review);
    expect(parseQualificationStructuredOutput("idp", { candidate: idp })).toStrictEqual(idp);
  });

  it.each([
    [], { experiences: { 0: "被伪装的数组" } }, { profile: { summary: "有效文本", achievements: [false] } },
    JSON.parse('{"data":{"__proto__":{"summary":"注入"},"summary":"文本"}}'),
  ])("拒绝类型错误或恶意字段 %j", (value) => {
    expect(() => parseQualificationStructuredOutput("profile", value)).toThrowError(expect.objectContaining({
      name: "DomainError", code: "AI_PROVIDER_RESPONSE_INVALID", status: 502, reasonCode: "qualification_provider_output_invalid",
    }));
  });
});
