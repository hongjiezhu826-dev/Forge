export const INTAKE_ATTESTATION = "本人确认所填资料及所附简历真实、完整，并同意将这些资料用于本次招聘登记和后续联系。";
export const INTAKE_FIELDS = [
  { key: "filledAt", label: "填表日期", type: "date", required: true },
  { key: "positionTitle", label: "应聘职位", type: "text", required: true },
  { key: "name", label: "姓名", type: "text", required: true },
  { key: "phone", label: "联系电话", type: "tel", required: true },
  { key: "email", label: "电子邮箱", type: "email", required: true },
  { key: "gender", label: "性别", type: "text", required: true },
  { key: "birthDate", label: "出生日期", type: "date", required: true },
  { key: "height", label: "身高（cm）", type: "text", required: true },
  { key: "education", label: "学历", type: "text", required: true },
  { key: "nativePlace", label: "籍贯", type: "text", required: true },
  { key: "ethnicity", label: "民族", type: "text", required: true },
  { key: "politicalStatus", label: "政治面貌", type: "text", required: true },
  { key: "maritalStatus", label: "婚姻状况", type: "text", required: true },
  { key: "professionalTitle", label: "技术职称", type: "text", required: true },
  { key: "idNumber", label: "身份证或其他身份证件号码", type: "text", required: true },
  { key: "registeredAddress", label: "户口所在地", type: "text", required: true },
  { key: "currentAddress", label: "现住址", type: "text", required: true },
  { key: "computerSkills", label: "电脑操作水平", type: "text", required: true },
  { key: "languageSkills", label: "语言水平", type: "text", required: true },
  { key: "acceptOvertime", label: "是否能接受加班", type: "text", required: true },
  { key: "acceptTravel", label: "是否能接受出差", type: "text", required: true },
  { key: "acceptAssignment", label: "如有更好机会是否考虑外派", type: "text", required: true },
  { key: "personalStatement", label: "个人说明", type: "textarea", required: true },
] as const;
export const INTAKE_SECTIONS = [
  { key: "educationHistory", label: "学习经历", maxRows: 5, fields: [
    { key: "startDate", label: "开始时间", type: "text" }, { key: "endDate", label: "截止时间", type: "text" },
    { key: "school", label: "学校或培训机构", type: "text" }, { key: "major", label: "学习专业", type: "text" }, { key: "certificate", label: "证书", type: "text" },
  ] },
  { key: "workHistory", label: "工作经历", maxRows: 8, fields: [
    { key: "startDate", label: "开始时间", type: "text" }, { key: "endDate", label: "截止时间", type: "text" },
    { key: "company", label: "单位名称", type: "text" }, { key: "position", label: "担任职务", type: "text" }, { key: "salary", label: "薪资", type: "text" },
  ] },
  { key: "familyMembers", label: "家庭成员", maxRows: 5, fields: [
    { key: "name", label: "姓名", type: "text" }, { key: "relationship", label: "关系", type: "text" }, { key: "address", label: "联系方式", type: "text" },
  ] },
] as const;

// Unversioned archives and already-open legacy forms retain their signed wording.
export const INTAKE_TEMPLATE_VERSION = "s3-04-2026-09-30";
export const FIRST_APPLICATION_VERSION = "first-application-v1";
export const INTAKE_TEMPLATE_SOURCE = "Q/BY 0003-03A";
export const CURRENT_INTAKE_ATTESTATION = "本人入职申请所填写的资料全部属实，所提供的有关证明证件全部属本人真实有效证件，如有虚假，本人愿意随时接受公司无条件的解除劳动关系，并承担因此而产生的相关法律责任。";
export const CURRENT_INTAKE_FIELDS = INTAKE_FIELDS.filter(field => field.key !== "acceptOvertime").map(field => ({...field,
  label: field.key === "idNumber" ? "身份证号码" : field.key === "email" ? "电子邮箱（招聘联系）"
    : field.key === "acceptAssignment" ? "如有更好的发展机会，是否能考虑外派" : field.label,
}));
export const CURRENT_INTAKE_SECTIONS = [
  ...INTAKE_SECTIONS.map(section => ({...section, fields: section.fields.map(field => ({...field,
    label: section.key === "familyMembers" && field.key === "address" ? "联系地址" : field.label,
  }))})),
  {key: "emergencyContacts", label: "遇紧急情况联络人", maxRows: 2, fields: [
    {key: "name", label: "姓名", type: "text"}, {key: "phone", label: "电话", type: "tel"}, {key: "address", label: "地址", type: "text"},
  ]},
];
export function intakeTemplate(value: unknown) {
  const version = value !== null && typeof value === "object" && "templateVersion" in value ? value.templateVersion : undefined;
  return version === INTAKE_TEMPLATE_VERSION
    ? {fields: CURRENT_INTAKE_FIELDS, sections: CURRENT_INTAKE_SECTIONS, attestation: CURRENT_INTAKE_ATTESTATION, source: INTAKE_TEMPLATE_SOURCE}
    : {fields: INTAKE_FIELDS, sections: INTAKE_SECTIONS, attestation: version === undefined ? INTAKE_ATTESTATION : "未记录可识别的真实性声明版本。", source: ""};
}

type ScalarKey = typeof INTAKE_FIELDS[number]["key"];
export type CandidateIntakeData = Record<Exclude<ScalarKey, "acceptOvertime">, string> & {
  templateVersion?: typeof INTAKE_TEMPLATE_VERSION;
  acceptOvertime?: string;
  emergencyContacts?: Array<{name: string; phone: string; address: string}>;
  consent: true;
  signature?: string;
  handwrittenSignature: string;
  educationHistory: Array<{ startDate: string; endDate: string; school: string; major: string; certificate: string }>;
  workHistory: Array<{ startDate: string; endDate: string; company: string; position: string; salary: string }>;
  familyMembers: Array<{ name: string; relationship: string; address: string }>;
};

const validationTemplates = {
  version: INTAKE_TEMPLATE_VERSION,
  firstApplicationVersion: FIRST_APPLICATION_VERSION,
  legacy: {fields: INTAKE_FIELDS, sections: INTAKE_SECTIONS},
  current: {fields: CURRENT_INTAKE_FIELDS, sections: CURRENT_INTAKE_SECTIONS},
};

// Keep this factory self-contained: its compiled source also runs in the nonce-protected public page.
function createIntakeValidation(templates: typeof validationTemplates) {
class CandidateIntakeValidationError extends Error {
  constructor(readonly field: string, message: string) { super(message); this.name = "CandidateIntakeValidationError"; }
}
const fail = (field: string, message: string): never => { throw new CandidateIntakeValidationError(field, message); };
function record(value: unknown): value is Record<string, unknown> { return value !== null && typeof value === "object" && !Array.isArray(value); }
function valueOf(value: unknown, key: string, label: string, max = 300): string {
  if (value === undefined || value === null) return "";
  if (typeof value !== "string" || value.length > max || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value)) return fail(key, `${label}内容无效或过长。`);
  if (key !== "personalStatement" && /[\r\n\t]/.test(value)) return fail(key, `${label}不能包含换行。`);
  return value.trim();
}
function validDate(value: string, monthAllowed: boolean): boolean {
  if (!value) return true;
  const match = /^(\d{4})-(\d{2})(?:-(\d{2}))?$/.exec(value);
  if (!match || (!monthAllowed && !match[3])) return false;
  const year = Number(match[1]), month = Number(match[2]), day = Number(match[3] ?? 1);
  if (year < 1900 || year > 2200 || month < 1 || month > 12) return false;
  return day >= 1 && day <= new Date(Date.UTC(year, month, 0)).getUTCDate();
}
function historyDate(value: string): {year: number; month: number; day?: number} | null {
  const numeric = /^(\d{4})([-/.])(\d{1,2})(?:\2(\d{1,2}))?$/.exec(value);
  const chinese = /^(\d{4})年(\d{1,2})月(?:(\d{1,2})日)?$/.exec(value);
  const year = Number(numeric?.[1] ?? chinese?.[1]);
  const month = Number(numeric?.[3] ?? chinese?.[2]);
  const dayText = numeric?.[4] ?? chinese?.[3], day = dayText === undefined ? undefined : Number(dayText);
  if (!Number.isInteger(year) || year < 1900 || year > 2200 || !Number.isInteger(month) || month < 1 || month > 12
    || day !== undefined && (day < 1 || day > new Date(Date.UTC(year, month, 0)).getUTCDate())) return null;
  return {year, month, ...(day === undefined ? {} : {day})};
}
function validPhone(value: string): boolean {
  return /^[+\d ()-]+$/.test(value) && value.replace(/\D/g, "").length >= 7 && value.replace(/\D/g, "").length <= 18;
}

function validEmail(value: string): boolean {
  return value.length <= 254 && /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?\.[A-Za-z]{2,63}$/.test(value) && !value.includes("..");
}

function validateFirstApplication(input: unknown) {
  if (!record(input) || input.templateVersion !== templates.firstApplicationVersion ||
      Object.keys(input).some(key => !["templateVersion", "name", "positionTitle", "email", "phone"].includes(key))) {
    return fail("form", "首次投递资料无效，请重新打开投递链接。");
  }
  const name = valueOf(input.name, "name", "姓名", 160);
  const positionTitle = valueOf(input.positionTitle, "positionTitle", "应聘岗位", 160);
  const phone = valueOf(input.phone, "phone", "电话", 80), email = valueOf(input.email, "email", "邮箱", 254);
  if (!name) return fail("name", "请填写姓名。");
  if (!positionTitle) return fail("positionTitle", "请核对应聘岗位。");
  if (!phone && !email) return fail("phone", "请填写联系电话或邮箱。");
  if (phone && !validPhone(phone)) return fail("phone", "请填写有效的联系电话。");
  if (email && !validEmail(email)) return fail("email", "请填写有效的电子邮箱。");
  return {templateVersion: templates.firstApplicationVersion, name, positionTitle, phone, email};
}

function validateHandwrittenSignature(value: unknown): string {
  const prefix = "data:image/png;base64,", maxBytes = 80 * 1024;
  const invalid = () => fail("handwrittenSignature", "请重新手写签名，签名须为900×300像素且不超过80KB的PNG图片。");
  if (typeof value !== "string" || !value.startsWith(prefix) || value.length > prefix.length + Math.ceil(maxBytes / 3) * 4) return invalid();
  const encoded = value.slice(prefix.length);
  if (!encoded || encoded.length % 4 || !/^[A-Za-z0-9+/]*={0,2}$/.test(encoded)) return invalid();
  let bytes: string;
  try { bytes = atob(encoded); } catch { return invalid(); }
  if (bytes.length < 45 || bytes.length > maxBytes || btoa(bytes) !== encoded) return invalid();
  const uint32 = (offset: number) => ((bytes.charCodeAt(offset) * 0x1000000) + (bytes.charCodeAt(offset + 1) << 16) + (bytes.charCodeAt(offset + 2) << 8) + bytes.charCodeAt(offset + 3));
  if (bytes.slice(0, 8) !== "\x89PNG\r\n\x1a\n" || uint32(8) !== 13 || bytes.slice(12, 16) !== "IHDR"
    || uint32(16) !== 900 || uint32(20) !== 300 || bytes.slice(-12) !== "\0\0\0\0IEND\xaeB\x60\x82") return invalid();
  return value;
}

/** Preserve the submitted fields without evaluating suitability or filling missing personal data. */
function validateCandidateIntake(input: unknown): CandidateIntakeData {
  if (!record(input)) return fail("form", "登记资料格式无效。");
  if (input.templateVersion !== undefined && input.templateVersion !== templates.version) return fail("templateVersion", "登记表版本无效，请重新打开邀请链接。");
  const template = input.templateVersion === templates.version ? templates.current : templates.legacy;
  const allowed = new Set<string>([...template.fields.map(field => field.key), ...template.sections.map(section => section.key), "consent", "handwrittenSignature", "signature", "templateVersion"]);
  if (Object.keys(input).some(key => !allowed.has(key))) return fail("form", "登记资料包含不支持的字段。");
  const output: Record<string, unknown> = {};
  if (input.templateVersion !== undefined) output.templateVersion = input.templateVersion;
  for (const field of template.fields) {
    const limit = field.key === "personalStatement" ? 3000 : field.key === "name" ? 160 : field.key === "phone" ? 80 : 320;
    const value = valueOf(input[field.key], field.key, field.label, limit);
    if ("required" in field && field.required && !value) return fail(field.key, `请填写${field.label}。`);
    output[field.key] = value;
  }
  const email = output.email as string;
  if (!validEmail(email)) return fail("email", "请填写有效的电子邮箱。");
  if (!validPhone(output.phone as string)) return fail("phone", "请填写有效的联系电话。");
  if (!validDate(output.filledAt as string, false)) return fail("filledAt", "填表日期无效。");
  for (const key of input.templateVersion ? ["acceptTravel", "acceptAssignment"] : ["acceptOvertime", "acceptTravel", "acceptAssignment"]) {
    if (output[key] !== "是" && output[key] !== "否") return fail(key, "请选择是或否。");
  }
  if (!validDate(output.birthDate as string, false)) return fail("birthDate", "出生日期无效。");
  // Old pages may still submit this field; new registrations rely on handwriting alone.
  if (input.signature !== undefined) {
    const signature = valueOf(input.signature, "signature", "填写人签名", 160);
    if (signature !== output.name) return fail("signature", "请使用与姓名一致的本人签名。");
    output.signature = signature;
  }
  output.handwrittenSignature = validateHandwrittenSignature(input.handwrittenSignature);
  if (input.consent !== true) return fail("consent", "请确认资料真实性及招聘用途说明。");
  output.consent = true;
  for (const section of template.sections) {
    const rows = input[section.key] ?? [];
    if (!Array.isArray(rows) || rows.length < 1 || rows.length > section.maxRows) return fail(section.key, `${section.label}请填写1至${section.maxRows}条；不适用的项目请填写“无”。`);
    output[section.key] = rows.map((row, index) => {
      if (!record(row) || Object.keys(row).some(key => !section.fields.some(field => field.key === key))) return fail(section.key, `${section.label}格式无效。`);
      const result: Record<string, string> = {};
      for (const field of section.fields) {
        const key = `${section.key}.${index}.${field.key}`, value = valueOf(row[field.key], key, field.label);
        if (!value) return fail(key, `请填写${section.label}的${field.label}；不适用请填写“无”。`);
        if (section.key === "emergencyContacts" && field.key === "phone" && !validPhone(value)) return fail(key, "请填写有效的紧急联络人电话。");
        if ((field.key === "startDate" || field.key === "endDate") && value !== "无"
          && !(field.key === "endDate" && value === "至今") && !historyDate(value)) {
          return fail(key, `${section.label}的${field.label}无效，请按2020-09或2020年9月填写${field.key === "endDate" ? "；仍在进行可填“至今”" : ""}。`);
        }
        result[field.key] = value;
      }
      if ((result.startDate === "无") !== (result.endDate === "无")) return fail(`${section.key}.${index}.endDate`, `${section.label}的开始和截止时间应同时填写“无”。`);
      if (result.startDate === "无" && Object.values(result).some(value => value !== "无")) return fail(`${section.key}.${index}.startDate`, `${section.label}不适用时请整行填写“无”。`);
      if (result.startDate && result.endDate && result.startDate !== "无" && result.endDate !== "至今") {
        const start = historyDate(result.startDate)!, end = historyDate(result.endDate)!;
        const monthOrder = (start.year * 12 + start.month) - (end.year * 12 + end.month);
        if (monthOrder > 0 || monthOrder === 0 && start.day !== undefined && end.day !== undefined && start.day > end.day) {
          return fail(`${section.key}.${index}.endDate`, `${section.label}的截止时间应不早于开始时间。`);
        }
      }
      return result;
    });
  }
  return output as CandidateIntakeData;
}
return {CandidateIntakeValidationError, validateCandidateIntake, validateFirstApplication, validateHandwrittenSignature};
}

export const {CandidateIntakeValidationError, validateCandidateIntake, validateFirstApplication, validateHandwrittenSignature} = createIntakeValidation(validationTemplates);

export function intakeClientValidationSource(): string {
  const configuration = JSON.stringify(validationTemplates).replaceAll("<", "\\u003c");
  return `(${createIntakeValidation.toString()})(${configuration})`;
}

export function intakeValidationReasonCode(field: string): string {
  const allowed = new Set<string>(["form", "templateVersion", "consent", "handwrittenSignature", "signature", ...INTAKE_FIELDS.map(item => item.key)]);
  for (const section of CURRENT_INTAKE_SECTIONS) {
    allowed.add(section.key);
    for (let index = 0; index < section.maxRows; index++) for (const item of section.fields) allowed.add(`${section.key}.${index}.${item.key}`);
  }
  return `intake_validation.${allowed.has(field) ? field.toLowerCase() : "form"}`;
}
