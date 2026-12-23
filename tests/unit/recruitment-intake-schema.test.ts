import { describe, expect, it } from "vitest";
import { INTAKE_SIGNATURE_PNG } from "../fixtures/recruitment-intake";
import { INTAKE_FIELDS, validateCandidateIntake } from "../../lib/recruitmentIntake/schema";

const valid = () => ({
  ...Object.fromEntries(INTAKE_FIELDS.map(field => [field.key, "无"])),
  filledAt: "2026-09-27", positionTitle: "工程师", name: "测试候选人", phone: "13800000000", email: "candidate@example.test",
  handwrittenSignature: INTAKE_SIGNATURE_PNG,
  birthDate: "2000-01-01", signature: "测试候选人", consent: true,
  acceptOvertime: "是", acceptTravel: "否", acceptAssignment: "是",
  educationHistory: [{ startDate: "2020-09", endDate: "2024-06", school: "示例大学", major: "工程", certificate: "学士" }],
  workHistory: [{ startDate: "无", endDate: "无", company: "无", position: "无", salary: "无" }],
  familyMembers: [{ name: "家人", relationship: "父亲", address: "示例地址" }],
});
describe("candidate registration", () => {
  it.each(["2020-9", "2020/9", "2020.9", "2020年9月", "2020年9月1日"])("preserves a common history date spelling %s", startDate => {
    const input = valid();
    input.educationHistory[0].startDate = startDate;
    input.educationHistory[0].endDate = "至今";
    expect(validateCandidateIntake(input).educationHistory[0]).toEqual(input.educationHistory[0]);
  });
  it.each([
    ["2024-12", "2024-2"], ["2024年12月", "2024/2"],
    ["2024-02-29", "2024-02-28"], ["2023-2-29", "至今"],
    ["至今", "至今"], ["2020-09", "无"], ["2020-09/01", "至今"],
  ])("rejects invalid or reversed history dates %s to %s", (startDate, endDate) => {
    const input = valid(); input.educationHistory[0] = {...input.educationHistory[0], startDate, endDate};
    expect(() => validateCandidateIntake(input)).toThrow();
  });
  it("preserves a complete registration including explicitly inapplicable work history", () => {
    expect(validateCandidateIntake(valid())).toEqual(valid());
  });
  it("accepts handwritten-only signing without inventing a typed signature", () => {
    const input: Record<string, unknown> = { ...valid() };
    delete input.signature;
    const output = validateCandidateIntake(input);
    expect(output).toEqual(input);
    expect(output).not.toHaveProperty("signature");
    expect(INTAKE_FIELDS.map(field => field.key)).not.toContain("signature");
  });
  it("keeps validation and submitted text for legacy typed signatures", () => {
    expect(validateCandidateIntake({ ...valid(), signature: " 测试候选人 " }).signature).toBe("测试候选人");
    for (const signature of ["", null, "其他人", "测试候选人\n", 123, "字".repeat(161)]) {
      expect(() => validateCandidateIntake({ ...valid(), signature })).toThrow();
    }
  });
  it("requires every scalar in the current form", () => {
    for (const field of INTAKE_FIELDS) {
      expect(field).toMatchObject({ required: true });
      expect(() => validateCandidateIntake({ ...valid(), [field.key]: "" }), field.key).toThrow();
    }
  });
  it.each([
    { handwrittenSignature: undefined }, { handwrittenSignature: "" },
    { handwrittenSignature: "https://example.test/signature.png" },
    { handwrittenSignature: "data:image/svg+xml;base64,PHN2Zy8+" },
    { handwrittenSignature: "data:image/png;base64,not!base64" },
    { handwrittenSignature: "data:image/png;base64," + btoa("not a PNG") },
    { handwrittenSignature: INTAKE_SIGNATURE_PNG.slice(0, -4) },
    { handwrittenSignature: "data:image/png;base64," + Buffer.alloc(80 * 1024 + 1).toString("base64") },
    { handwrittenSignature: (() => { const bytes = Buffer.from(INTAKE_SIGNATURE_PNG.split(",")[1], "base64"); bytes.writeUInt32BE(899, 16); return "data:image/png;base64," + bytes.toString("base64"); })() },
    { consent: false }, { signature: "其他人" }, { email: "a\r\nBcc:x@y.test" },
    { phone: "x" }, { birthDate: "2000-02-30" }, { filledAt: "2026-02-30" }, { arbitraryField: "x" },
    { criminalRecord: "无" }, { emergencyContacts: [] }, { acceptOvertime: "待定" },
    { familyMembers: [] }, { workHistory: undefined }, { educationHistory: [] },
    { familyMembers: [{ name: "家人", relationship: "", address: "地址" }] },
    { familyMembers: Array.from({ length: 6 }, () => ({ name: "家人", relationship: "父亲", address: "地址" })) },
    { workHistory: [{ startDate: "2024-05", endDate: "2020-01", company: "单位", position: "职员", salary: "5000" }] },
    { workHistory: [{ startDate: "无", endDate: "2024-01", company: "无", position: "无", salary: "无" }] },
    { workHistory: [{ startDate: "无", endDate: "无", company: "单位", position: "无", salary: "无" }] },
    { educationHistory: [{ ...valid().educationHistory[0], certificate: "" }] },
    { educationHistory: [{ ...valid().educationHistory[0], injected: true }] },
    { personalStatement: "x".repeat(3001) }, { idNumber: "a\u0000b" },
  ])("rejects missing, invalid or removed fields %#", patch => expect(() => validateCandidateIntake({ ...valid(), ...patch })).toThrow());
});
