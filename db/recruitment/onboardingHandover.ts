import { revalidateTenantScope } from "../../app/auth/accountGroupContext";
import type { TenantScope } from "../accountGroupTypes";
import { offerMailSender, type OfferMailSender } from "../recruitmentMail";
import { canAccessRequisition, canExecuteApplication } from "./repository/core";
import { runTenantTransaction } from "../tenantTransactions";
import { DomainError, expectedHttpError } from "../../lib/server/httpErrors";
import { parseOfferValues } from "../../lib/validation/runtimeSchemas";
import {
  buildHandoverEmailForRecipient,
  computeAutoUrgent,
  DEFAULT_CANDIDATE_BRING_ITEMS,
  DEFAULT_OFFICE_SUPPLY_KIT,
  defaultSelectedRecipientsForTrack,
  formatBeijingReportTime,
  formatOfferSalarySummary,
  HANDOVER_RECIPIENT_META,
  HANDOVER_RECIPIENT_ORDER,
  isValidHandoverEmail,
  type HandoverAttachmentSlot,
  type HandoverFieldSource,
  type HandoverFormFields,
  type HandoverRecipientConfig,
  type HandoverRecipientKey,
  type HandoverSendRecord,
  type OnboardingTrack,
} from "../../lib/recruitment/onboardingHandover";

const DEFAULTS_STATE_KEY = "onboarding_handover_recipients";
const DRAFT_STATE_PREFIX = "onboarding_handover_draft:";
const AUDIT_ENTITY_TYPE = "onboarding-handover";
const AUDIT_ACTION_SEND = "send_onboarding_handover";
const FIXED_RECIPIENTS = ["it", "ssc", "hrbp", "admin"] as const;
const DEFAULT_LOOKUP_NAMES = {
  it: "IT 对接人",
  ssc: "SSC 对接人",
  hrbp: "HRBP 对接人",
  admin: "行政 对接人",
};
const DEPARTMENT_ALIASES = new Map<string, string>();
const ALLOWED_ATTACHMENT_EXTS = new Set([
  "docx",
  "doc",
  "xlsx",
  "xls",
  "pdf",
  "png",
  "jpg",
  "jpeg",
  "webp",
  "txt",
  "csv",
]);
const MAX_SINGLE_ATTACHMENT_BYTES = 10 * 1024 * 1024;
const MAX_SLOT_ATTACHMENT_BYTES = 15 * 1024 * 1024;
const MAX_SLOT_ATTACHMENT_COUNT = 5;

export type HandoverUploadedFile = {
  filename: string;
  bytes: Uint8Array;
};

export type HandoverAttachmentsBySlot = Partial<Record<HandoverAttachmentSlot, readonly HandoverUploadedFile[]>>;

export type HandoverDirectoryContact = { name: string; email: string; departmentName: string };
type HandoverEmailSource = "draft" | "default" | "feishu_directory" | "employee_record" | "offer";

export type HandoverContextResponse = {
  applicationId: string;
  applicationStage: string;
  offerStatus: string;
  eligible: boolean;
  ineligibleReason: string;
  canExecute: boolean;
  senderMailbox: { configured: boolean; email: string };
  autoUrgent: boolean;
  daysUntilReport: number | null;
  fields: HandoverFormFields;
  fieldSources: Partial<Record<keyof HandoverFormFields, HandoverFieldSource>>;
  recipients: HandoverRecipientConfig[];
  directoryContacts: HandoverDirectoryContact[];
  recipientEmailSources: Partial<Record<HandoverRecipientKey, HandoverEmailSource>>;
  defaultRecipients: Partial<Record<HandoverRecipientKey, { name: string; email: string }>>;
  recommendedSelection: HandoverRecipientKey[];
  history: HandoverSendRecord[];
};

export type HandoverSendOutcomeItem = {
  recipientKey: HandoverRecipientKey;
  recipientName: string;
  toEmail: string;
  status: "sent" | "failed" | "uncertain";
  messageId?: string;
  errorCode?: string;
  errorMessage?: string;
  attachmentNames: string[];
};

export type HandoverSendResult = {
  sentCount: number;
  failedCount: number;
  uncertainCount: number;
  results: HandoverSendOutcomeItem[];
  history: HandoverSendRecord[];
};

export type OnboardingHandoverDependencies = {
  sender?: (db: D1Database, scope: TenantScope) => Promise<OfferMailSender>;
  now?: () => Date;
};

type ApplicationRow = {
  id: string;
  current_stage: string;
  status: string;
  candidate_id: string;
  requisition_id: string;
  candidate_name: string;
  candidate_phone: string;
  candidate_email: string;
  position_title: string;
  business_unit: string;
  department: string;
};

type OfferRow = {
  id: string;
  status: string;
  template_kind: string;
  values_json: string;
  responded_at: string;
};

type StoredDefaults = Partial<Record<HandoverRecipientKey, { name: string; email: string }>>;

type StoredDraft = {
  fields?: Partial<HandoverFormFields>;
  recipients?: Partial<Record<HandoverRecipientKey, { name?: string; email?: string }>>;
  updatedAt?: string;
};

const actor = (scope: TenantScope) => ({
  accountGroup: scope,
  username: scope.actorUsername,
  userId: scope.actorUserId,
  role: scope.effectiveRole,
});

function cleanText(value: unknown, maxLen: number): string {
  if (typeof value !== "string") return "";
  return value.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, "").trim().slice(0, maxLen);
}

function cleanTrack(value: unknown, fallback: OnboardingTrack): OnboardingTrack {
  if (value === "headquarters" || value === "headquarters_transit" || value === "overseas_direct") {
    return value;
  }
  return fallback;
}

function validId(value: unknown): string {
  const id = cleanText(value, 120);
  if (!id) throw expectedHttpError("invalid_request");
  return id;
}

function parseJsonSafe<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function inferTrack(positionTitle: string, department: string, reportLocation: string): OnboardingTrack {
  const combined = `${positionTitle} ${department} ${reportLocation}`;
  if (/总部所在地/.test(reportLocation) && /海外|泰国|越南|印尼|墨西哥|马来|欧洲|美洲/.test(combined)) {
    return "headquarters_transit";
  }
  if (!/总部所在地/.test(reportLocation) && /海外|泰国|越南|印尼|墨西哥|马来|欧洲|美洲/.test(combined)) {
    return "overseas_direct";
  }
  return "headquarters";
}

function sanitizeFields(raw: unknown, base: HandoverFormFields): HandoverFormFields {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return base;
  const input = raw as Record<string, unknown>;
  const pick = (key: keyof HandoverFormFields, max = 500): string =>
    typeof input[key] === "string" ? cleanText(input[key], max) : String(base[key] ?? "");
  return {
    candidateName: pick("candidateName", 120),
    centerName: pick("centerName", 120),
    departmentName: pick("departmentName", 120),
    positionTitle: pick("positionTitle", 160),
    candidatePhone: pick("candidatePhone", 40),
    englishName: pick("englishName", 120),
    reportAt: pick("reportAt", 80),
    reportLocation: pick("reportLocation", 240),
    salarySummary: pick("salarySummary", 800),
    salaryPaymentMethod: pick("salaryPaymentMethod", 300),
    studyPlanText: pick("studyPlanText", 2000),
    workstationArrangement: pick("workstationArrangement", 300),
    onboardingTrack: cleanTrack(input.onboardingTrack, base.onboardingTrack),
    needsVisa: typeof input.needsVisa === "boolean" ? input.needsVisa : base.needsVisa,
    officeSupplyKit: pick("officeSupplyKit", 400),
    arrivalTime: pick("arrivalTime", 120),
    stayDuration: pick("stayDuration", 120),
    departureTime: pick("departureTime", 120),
    routeOriginDestination: pick("routeOriginDestination", 240),
    visaChecklistNote: pick("visaChecklistNote", 1000),
    candidateBringItems: pick("candidateBringItems", 1500),
    candidateOtherInfo: pick("candidateOtherInfo", 1500),
    urgentOnboarding: typeof input.urgentOnboarding === "boolean" ? input.urgentOnboarding : base.urgentOnboarding,
    urgentStatusNote: pick("urgentStatusNote", 500),
  };
}

function sanitizeRecipientOverrides(raw: unknown): Partial<Record<HandoverRecipientKey, { name: string; email: string }>> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const result: Partial<Record<HandoverRecipientKey, { name: string; email: string }>> = {};
  const record = raw as Record<string, unknown>;
  for (const key of HANDOVER_RECIPIENT_ORDER) {
    const entry = record[key];
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
    const obj = entry as Record<string, unknown>;
    const name = cleanText(obj.name, 80);
    const email = cleanText(obj.email, 254);
    result[key] = { name, email };
  }
  return result;
}

function validateUploadedFiles(files: readonly HandoverUploadedFile[] | undefined): HandoverUploadedFile[] {
  if (!files || files.length === 0) return [];
  if (files.length > MAX_SLOT_ATTACHMENT_COUNT) {
    throw new DomainError({
      code: "HANDOVER_ATTACHMENT_LIMIT",
      status: 400,
      publicMessage: `单类附件最多支持 ${MAX_SLOT_ATTACHMENT_COUNT} 个文件。`,
      reasonCode: "handover_attachment_limit",
    });
  }
  let totalBytes = 0;
  const normalized: HandoverUploadedFile[] = [];
  for (const file of files) {
    const safeName = cleanText(file.filename, 120).replace(/[\\/"]/g, "_");
    const extMatch = /\.([A-Za-z0-9]{1,8})$/.exec(safeName);
    const ext = extMatch ? extMatch[1].toLowerCase() : "";
    if (!safeName || !ext || !ALLOWED_ATTACHMENT_EXTS.has(ext)) {
      throw new DomainError({
        code: "HANDOVER_ATTACHMENT_TYPE_UNSUPPORTED",
        status: 400,
        publicMessage: `不支持附件「${safeName || "未命名文件"}」的格式，请上传 Word、Excel、PDF 或常见图片文件。`,
        reasonCode: "handover_attachment_type_unsupported",
      });
    }
    if (!(file.bytes instanceof Uint8Array) || file.bytes.byteLength === 0) {
      throw new DomainError({
        code: "HANDOVER_ATTACHMENT_EMPTY",
        status: 400,
        publicMessage: `附件「${safeName}」为空文件，请重新选择。`,
        reasonCode: "handover_attachment_empty",
      });
    }
    if (file.bytes.byteLength > MAX_SINGLE_ATTACHMENT_BYTES) {
      throw new DomainError({
        code: "HANDOVER_ATTACHMENT_TOO_LARGE",
        status: 400,
        publicMessage: `附件「${safeName}」超过 10MB 限制。`,
        reasonCode: "handover_attachment_too_large",
      });
    }
    totalBytes += file.bytes.byteLength;
    if (totalBytes > MAX_SLOT_ATTACHMENT_BYTES) {
      throw new DomainError({
        code: "HANDOVER_ATTACHMENT_TOTAL_TOO_LARGE",
        status: 400,
        publicMessage: "同类附件总大小不能超过 15MB。",
        reasonCode: "handover_attachment_total_too_large",
      });
    }
    normalized.push({ filename: safeName, bytes: file.bytes });
  }
  return normalized;
}

async function loadApplication(db: D1Database, scope: TenantScope, applicationId: string, writeRequired: boolean): Promise<{
  app: ApplicationRow;
  canExecute: boolean;
}> {
  await revalidateTenantScope(db, scope);
  const id = validId(applicationId);
  const app = await db
    .prepare(
      `SELECT a.id, a.current_stage, a.status, a.candidate_id, a.requisition_id,
         c.name AS candidate_name, c.phone AS candidate_phone, c.email AS candidate_email,
         r.title AS position_title, r.business_unit, r.department
       FROM recruitment_applications a
       JOIN recruitment_candidates c ON c.account_group_id=a.account_group_id AND c.id=a.candidate_id AND c.deleted_at=''
       JOIN recruitment_requisitions r ON r.account_group_id=a.account_group_id AND r.id=a.requisition_id AND r.deleted_at=''
       WHERE a.account_group_id=? AND a.id=? AND a.deleted_at=''`,
    )
    .bind(scope.accountGroupId, id)
    .first<ApplicationRow>();
  if (!app) throw expectedHttpError("resource_not_found");
  const currentActor = actor(scope);
  const canExecute = await canExecuteApplication(db, currentActor, app.id);
  if (writeRequired) {
    if (!canExecute) throw expectedHttpError("access_denied");
  } else if (!canExecute && !(await canAccessRequisition(db, currentActor, app.requisition_id))) {
    throw expectedHttpError("access_denied");
  }
  return { app, canExecute };
}

async function loadHistory(db: D1Database, groupId: string, applicationId: string): Promise<HandoverSendRecord[]> {
  const rows = await db
    .prepare(
      `SELECT id, actor_username, metadata, created_at
       FROM recruitment_audit_events
       WHERE account_group_id=? AND entity_type=? AND entity_id=? AND action=?
       ORDER BY created_at DESC, rowid DESC LIMIT 60`,
    )
    .bind(groupId, AUDIT_ENTITY_TYPE, applicationId, AUDIT_ACTION_SEND)
    .all<{ id: string; actor_username: string; metadata: string; created_at: string }>();
  const history: HandoverSendRecord[] = [];
  for (const row of rows.results) {
    const meta = parseJsonSafe<Record<string, unknown>>(row.metadata, {});
    const key = meta.recipientKey as HandoverRecipientKey;
    if (!HANDOVER_RECIPIENT_ORDER.includes(key)) continue;
    const status =
      meta.status === "sent" || meta.status === "failed" || meta.status === "uncertain"
        ? meta.status
        : "failed";
    history.push({
      id: row.id,
      recipientKey: key,
      recipientRole: typeof meta.recipientRole === "string" ? meta.recipientRole : HANDOVER_RECIPIENT_META[key].roleLabel,
      recipientName: typeof meta.recipientName === "string" ? meta.recipientName : HANDOVER_RECIPIENT_META[key].defaultName,
      toEmail: typeof meta.toEmail === "string" ? meta.toEmail : "",
      subject: typeof meta.subject === "string" ? meta.subject : "",
      attachmentNames: Array.isArray(meta.attachmentNames)
        ? meta.attachmentNames.filter((item): item is string => typeof item === "string")
        : [],
      status,
      errorCode: typeof meta.errorCode === "string" ? meta.errorCode : "",
      sentAt: typeof meta.sentAt === "string" && meta.sentAt ? meta.sentAt : row.created_at,
      actorUsername: row.actor_username,
      urgent: Boolean(meta.urgent),
    });
  }
  return history;
}

type DirectoryDepartment = { id: string; name: string; leader_id: string };

const personNameKey = (name: string) => name.normalize("NFKC").toLowerCase().replace(/\s+/gu, "");
const stripDepartmentCode = (name: string) => name.normalize("NFKC").replace(/(?:\s*\(\s*[a-z][a-z0-9\s_-]*\))+\s*$/iu, "").trim();
const departmentNameKey = (name: string) => stripDepartmentCode(name).toLowerCase().replace(/[\s·・•/\p{Pd}]+/gu, "");

function recordUniqueEmail(emails: Map<string, string>, name: string, email: string) {
  const previous = emails.get(name);
  emails.set(name, previous === undefined || previous.toLowerCase() === email.toLowerCase() ? email : "");
}

async function loadFeishuDirectory(db: D1Database, groupId: string) {
  const [people, departments] = await Promise.all([
    db.prepare(`SELECT id, name, enterprise_email, json_extract(department_ids_json, '$[0]') AS department_id
      FROM probation_org_people WHERE account_group_id=? AND enterprise_email<>'' AND staff_status<>'blocked'
      ORDER BY id`)
      .bind(groupId).all<{ id: string; name: string; enterprise_email: string; department_id: string | null }>(),
    db.prepare("SELECT id, name, leader_id FROM probation_org_departments WHERE account_group_id=?")
      .bind(groupId).all<DirectoryDepartment>(),
  ]);
  const departmentNames = new Map(departments.results.map(row => [row.id, row.name]));
  const contactsByName = new Map<string, HandoverDirectoryContact>();
  const contactsById = new Map<string, HandoverDirectoryContact>();
  const emailsByName = new Map<string, string>();
  for (const row of people.results) {
    const name = row.name.trim();
    const key = personNameKey(name);
    const email = row.enterprise_email.trim();
    if (!key || !isValidHandoverEmail(email)) continue;
    const contact = { name, email, departmentName: row.department_id ? departmentNames.get(row.department_id) ?? "" : "" };
    if (!contactsByName.has(key)) contactsByName.set(key, contact);
    contactsById.set(row.id, contact);
    recordUniqueEmail(emailsByName, key, email);
  }
  return {
    contacts: [...contactsByName.values()].sort((a, b) => a.name.localeCompare(b.name, "zh-CN")),
    contactsById,
    emailsByName,
    departments: departments.results,
  };
}

function findDepartmentLeader(directory: Awaited<ReturnType<typeof loadFeishuDirectory>>, departmentName: string) {
  const key = departmentNameKey(departmentName);
  if (!key) return undefined;
  const exact = directory.departments.filter(department => departmentNameKey(department.name) === key);
  const canonical = DEPARTMENT_ALIASES.get(key) ?? key;
  const matches = exact.length ? exact : directory.departments.filter(department => {
    const departmentKey = departmentNameKey(department.name);
    return (DEPARTMENT_ALIASES.get(departmentKey) ?? departmentKey) === canonical;
  });
  if (matches.length === 1) return directory.contactsById.get(matches[0].leader_id);
}

async function lookupEmployeeEmails(
  db: D1Database,
  groupId: string,
  names: readonly string[],
): Promise<Map<string, string>> {
  const wanted = [...new Set(names.map((n) => n.trim()).filter(Boolean))];
  const map = new Map<string, string>();
  if (wanted.length === 0) return map;
  const rows = await db
    .prepare(
      `SELECT name, email FROM employee_records
       WHERE account_group_id=? AND status='active' AND deleted_at='' AND email<>''
         AND name IN (SELECT value FROM json_each(?))`,
    )
    .bind(groupId, JSON.stringify(wanted))
    .all<{ name: string; email: string }>();
  for (const row of rows.results) {
    const email = row.email.trim();
    if (isValidHandoverEmail(email)) {
      recordUniqueEmail(map, personNameKey(row.name), email);
    }
  }
  return map;
}

export async function getOnboardingHandoverContext(
  db: D1Database,
  scope: TenantScope,
  applicationId: string,
  deps?: OnboardingHandoverDependencies,
): Promise<HandoverContextResponse> {
  const { app, canExecute } = await loadApplication(db, scope, applicationId, false);
  const group = scope.accountGroupId;
  const [offerRow, defaultsRow, draftRow, mailboxRow, history, directory] = await Promise.all([
    db
      .prepare(
        `SELECT id, status, template_kind, values_json, responded_at
         FROM recruitment_offer_deliveries
         WHERE account_group_id=? AND application_id=?
         ORDER BY CASE WHEN status='accepted' THEN 0 ELSE 1 END, created_at DESC, rowid DESC LIMIT 1`,
      )
      .bind(group, app.id)
      .first<OfferRow>(),
    db
      .prepare("SELECT value FROM forge_runtime_state WHERE account_group_id=? AND key=?")
      .bind(group, DEFAULTS_STATE_KEY)
      .first<{ value: string }>(),
    db
      .prepare("SELECT value FROM forge_runtime_state WHERE account_group_id=? AND key=?")
      .bind(group, `${DRAFT_STATE_PREFIX}${app.id}`)
      .first<{ value: string }>(),
    db
      .prepare(
        `SELECT app_id FROM recruitment_mail_connections
         WHERE account_group_id=? AND lower(owner_username)=lower(?) AND provider='feishu_imap' AND status='connected'
         LIMIT 1`,
      )
      .bind(group, scope.actorUsername)
      .first<{ app_id: string }>(),
    loadHistory(db, group, app.id),
    loadFeishuDirectory(db, group),
  ]);

  const offerValues = offerRow ? parseOfferValues(offerRow.values_json) : {};
  const offerStatus = offerRow?.status ?? "";
  const eligible =
    app.current_stage === "accepted" ||
    app.current_stage === "hired" ||
    offerStatus === "accepted";
  const ineligibleReason = eligible
    ? ""
    : "仅支持在候选人确认接受 Offer（或已录用待入职）后发起入职前信息交接知会。";

  const reportAtOffer = formatBeijingReportTime(offerValues.reportAt ?? "");
  const reportLocationOffer = (offerValues.workLocation ?? "").trim();
  const salarySummaryOffer = offerRow ? formatOfferSalarySummary(offerRow.template_kind, offerValues) : "";
  const positionTitle = (offerValues.positionTitle ?? "").trim() || app.position_title.trim();
  const departmentName = (offerValues.department ?? "").trim() || app.department.trim();
  const centerName = app.business_unit.trim();
  const candidateName = (offerValues.candidateName ?? "").trim() || app.candidate_name.trim();
  const candidatePhone = app.candidate_phone.trim();
  const offerCandidateEmail = (offerValues.candidateEmail ?? "").trim();
  const candidateEmail = offerCandidateEmail || app.candidate_email.trim();
  const inferredTrack = inferTrack(positionTitle, departmentName, reportLocationOffer);
  const nowMs = (deps?.now?.() ?? new Date()).getTime();
  const autoUrgency = computeAutoUrgent(reportAtOffer, nowMs);

  const baseFields: HandoverFormFields = {
    candidateName,
    centerName,
    departmentName,
    positionTitle,
    candidatePhone,
    englishName: "",
    reportAt: reportAtOffer,
    reportLocation: reportLocationOffer,
    salarySummary: salarySummaryOffer,
    salaryPaymentMethod: "",
    studyPlanText: "",
    workstationArrangement: "",
    onboardingTrack: inferredTrack,
    needsVisa: false,
    officeSupplyKit: DEFAULT_OFFICE_SUPPLY_KIT,
    arrivalTime: "",
    stayDuration: "",
    departureTime: "",
    routeOriginDestination: "",
    visaChecklistNote: "",
    candidateBringItems: DEFAULT_CANDIDATE_BRING_ITEMS,
    candidateOtherInfo: "",
    urgentOnboarding: autoUrgency.autoUrgent,
    urgentStatusNote: "",
  };

  const fieldSources: Partial<Record<keyof HandoverFormFields, HandoverFieldSource>> = {
    candidateName: offerValues.candidateName ? "offer" : candidateName ? "candidate" : "manual",
    centerName: centerName ? "requisition" : "manual",
    departmentName: offerValues.department ? "offer" : departmentName ? "requisition" : "manual",
    positionTitle: offerValues.positionTitle ? "offer" : positionTitle ? "requisition" : "manual",
    candidatePhone: candidatePhone ? "candidate" : "manual",
    reportAt: reportAtOffer ? "offer" : "manual",
    reportLocation: reportLocationOffer ? "offer" : "manual",
    salarySummary: salarySummaryOffer ? "offer" : "manual",
    officeSupplyKit: "default",
    candidateBringItems: "default",
  };

  const draft = parseJsonSafe<StoredDraft>(draftRow?.value, {});
  const fields = sanitizeFields(draft.fields, baseFields);
  if (draft.fields) {
    for (const [key, val] of Object.entries(draft.fields)) {
      const k = key as keyof HandoverFormFields;
      if (typeof val === "string" && val.trim() && val !== baseFields[k]) {
        fieldSources[k] = "draft";
      }
    }
  }
  const finalUrgency = computeAutoUrgent(fields.reportAt, nowMs);

  const storedDefaults = parseJsonSafe<StoredDefaults>(defaultsRow?.value, {});
  const reportToName = (offerValues.reportTo ?? "").trim();
  const employeeEmails = await lookupEmployeeEmails(db, group, [...Object.values(DEFAULT_LOOKUP_NAMES), reportToName]);
  const namedEmail = (name: string) => {
    const key = personNameKey(name);
    const feishuEmail = directory.emailsByName.get(key);
    // 同名邮箱有冲突时，员工档案中的姓名也无法核实身份。
    if (feishuEmail === "") return undefined;
    if (feishuEmail) return { email: feishuEmail, source: "feishu_directory" as const };
    const employeeEmail = employeeEmails.get(key);
    if (employeeEmail) return { email: employeeEmail, source: "employee_record" as const };
  };

  const defaultRecipients: StoredDefaults = {};
  const recipientEmailSources: HandoverContextResponse["recipientEmailSources"] = {};
  for (const key of FIXED_RECIPIENTS) {
    const saved = storedDefaults[key];
    const savedEmail = cleanText(saved?.email, 254);
    const resolved = savedEmail ? { email: savedEmail, source: "default" as const } : namedEmail(DEFAULT_LOOKUP_NAMES[key]);
    defaultRecipients[key] = {
      name: cleanText(saved?.name, 80) || HANDOVER_RECIPIENT_META[key].defaultName,
      email: resolved?.email ?? "",
    };
    if (resolved) recipientEmailSources[key] = resolved.source;
  }

  const reportToEmail = namedEmail(reportToName);
  const managerDepartment = fields.departmentName || fields.centerName;
  const departmentLeader = !cleanText(draft.recipients?.manager?.email, 254) && !reportToEmail
    ? findDepartmentLeader(directory, managerDepartment)
    : undefined;
  const managerDefault = {
    name: departmentLeader
      ? `${stripDepartmentCode(managerDepartment)}经理（${departmentLeader.name}）`
      : reportToName || HANDOVER_RECIPIENT_META.manager.defaultName,
    email: reportToEmail?.email ?? departmentLeader?.email ?? "",
  };
  if (reportToEmail) recipientEmailSources.manager = reportToEmail.source;
  else if (departmentLeader) recipientEmailSources.manager = "feishu_directory";
  if (offerCandidateEmail) recipientEmailSources.candidate = "offer";

  const recipients: HandoverRecipientConfig[] = HANDOVER_RECIPIENT_ORDER.map((key) => {
    const draftEntry = draft.recipients?.[key];
    const draftEmail = cleanText(draftEntry?.email, 254);
    if (draftEmail) recipientEmailSources[key] = "draft";
    const def = key === "candidate"
      ? { name: candidateName || HANDOVER_RECIPIENT_META[key].defaultName, email: candidateEmail }
      : key === "manager" ? managerDefault : defaultRecipients[key]!;
    return {
      key,
      name: cleanText(draftEntry?.name, 80) || def.name,
      email: draftEmail || def.email,
    };
  });

  return {
    applicationId: app.id,
    applicationStage: app.current_stage,
    offerStatus,
    eligible,
    ineligibleReason,
    canExecute,
    senderMailbox: {
      configured: Boolean(mailboxRow?.app_id),
      email: mailboxRow?.app_id ?? "",
    },
    autoUrgent: finalUrgency.autoUrgent,
    daysUntilReport: finalUrgency.daysRemaining,
    fields,
    fieldSources,
    recipients,
    directoryContacts: directory.contacts,
    recipientEmailSources,
    defaultRecipients,
    recommendedSelection: defaultSelectedRecipientsForTrack(fields.onboardingTrack),
    history,
  };
}

export async function saveOnboardingHandoverDefaults(
  db: D1Database,
  scope: TenantScope,
  applicationId: string,
  recipientsInput: unknown,
  deps?: OnboardingHandoverDependencies,
): Promise<StoredDefaults> {
  await loadApplication(db, scope, applicationId, true);
  const parsed = sanitizeRecipientOverrides(recipientsInput);
  const existingRow = await db
    .prepare("SELECT value FROM forge_runtime_state WHERE account_group_id=? AND key=?")
    .bind(scope.accountGroupId, DEFAULTS_STATE_KEY)
    .first<{ value: string }>();
  const merged: StoredDefaults = { ...parseJsonSafe<StoredDefaults>(existingRow?.value, {}) };
  for (const key of FIXED_RECIPIENTS) {
    const item = parsed[key];
    if (!item) continue;
    if (item.email && !isValidHandoverEmail(item.email)) {
      throw new DomainError({
        code: "HANDOVER_EMAIL_INVALID",
        status: 400,
        publicMessage: `${HANDOVER_RECIPIENT_META[key].roleLabel} 默认邮箱格式不正确，请核对后重试。`,
        reasonCode: "handover_email_invalid",
      });
    }
    merged[key] = {
      name: item.name || HANDOVER_RECIPIENT_META[key].defaultName,
      email: item.email,
    };
  }
  const now = (deps?.now?.() ?? new Date()).toISOString();
  await runTenantTransaction(db, scope, [
    db
      .prepare(
        `INSERT INTO forge_runtime_state(account_group_id,key,value,updated_at) VALUES(?,?,?,?)
         ON CONFLICT(account_group_id,key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at`,
      )
      .bind(scope.accountGroupId, DEFAULTS_STATE_KEY, JSON.stringify(merged), now),
  ]);
  return merged;
}

export async function saveOnboardingHandoverDraft(
  db: D1Database,
  scope: TenantScope,
  applicationId: string,
  fieldsInput: unknown,
  recipientsInput: unknown,
  deps?: OnboardingHandoverDependencies,
): Promise<{ savedAt: string }> {
  const ctx = await getOnboardingHandoverContext(db, scope, applicationId, deps);
  if (!ctx.canExecute) throw expectedHttpError("access_denied");
  const fields = sanitizeFields(fieldsInput, ctx.fields);
  const recipients = sanitizeRecipientOverrides(recipientsInput);
  const now = (deps?.now?.() ?? new Date()).toISOString();
  const payload: StoredDraft = { fields, recipients, updatedAt: now };
  await runTenantTransaction(db, scope, [
    db
      .prepare(
        `INSERT INTO forge_runtime_state(account_group_id,key,value,updated_at) VALUES(?,?,?,?)
         ON CONFLICT(account_group_id,key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at`,
      )
      .bind(scope.accountGroupId, `${DRAFT_STATE_PREFIX}${ctx.applicationId}`, JSON.stringify(payload), now),
  ]);
  return { savedAt: now };
}

export async function sendOnboardingHandover(
  db: D1Database,
  scope: TenantScope,
  input: {
    applicationId: string;
    recipientKeys: readonly string[];
    fields: unknown;
    recipients: unknown;
    saveAsDefaults?: boolean;
    attachmentsBySlot?: HandoverAttachmentsBySlot;
  },
  deps?: OnboardingHandoverDependencies,
): Promise<HandoverSendResult> {
  const ctx = await getOnboardingHandoverContext(db, scope, input.applicationId, deps);
  if (!ctx.canExecute) throw expectedHttpError("access_denied");
  if (!ctx.eligible) {
    throw new DomainError({
      code: "OFFER_NOT_ACCEPTED",
      status: 409,
      publicMessage: ctx.ineligibleReason || "候选人尚未确认接受 Offer，暂不可发送入职交接知会。",
      reasonCode: "offer_not_accepted",
    });
  }

  const selectedKeys: HandoverRecipientKey[] = [];
  for (const rawKey of input.recipientKeys ?? []) {
    const key = rawKey as HandoverRecipientKey;
    if (HANDOVER_RECIPIENT_ORDER.includes(key) && !selectedKeys.includes(key)) {
      selectedKeys.push(key);
    }
  }
  if (selectedKeys.length === 0) {
    throw new DomainError({
      code: "HANDOVER_RECIPIENTS_EMPTY",
      status: 400,
      publicMessage: "请至少勾选一位接收方后再发送知会邮件。",
      reasonCode: "handover_recipients_empty",
    });
  }

  const fields = sanitizeFields(input.fields, ctx.fields);
  const overrides = sanitizeRecipientOverrides(input.recipients);
  const recipientByKey = new Map<HandoverRecipientKey, HandoverRecipientConfig>();
  for (const base of ctx.recipients) {
    const over = overrides[base.key];
    recipientByKey.set(base.key, {
      key: base.key,
      name: over?.name || base.name,
      email: over?.email !== undefined ? over.email : base.email,
    });
  }

  for (const key of selectedKeys) {
    const target = recipientByKey.get(key)!;
    if (!isValidHandoverEmail(target.email)) {
      throw new DomainError({
        code: "HANDOVER_EMAIL_INVALID",
        status: 400,
        publicMessage: `请先为「${HANDOVER_RECIPIENT_META[key].roleLabel}」填写有效的接收邮箱。`,
        reasonCode: "handover_email_invalid",
      });
    }
  }

  const studyPlanFiles = validateUploadedFiles(input.attachmentsBySlot?.studyPlan);
  const adminFiles = validateUploadedFiles(input.attachmentsBySlot?.adminFiles);

  // 先持久化草稿（及可选默认邮箱），确保即便发信遇到网络异常也不丢失已补填内容。
  await saveOnboardingHandoverDraft(db, scope, ctx.applicationId, fields, overrides, deps);
  if (input.saveAsDefaults) {
    await saveOnboardingHandoverDefaults(db, scope, ctx.applicationId, overrides, deps);
  }

  const senderFactory = deps?.sender ?? ((database, tenantScope) => offerMailSender(database, tenantScope));
  const sender = await senderFactory(db, scope);
  const results: HandoverSendOutcomeItem[] = [];

  for (const key of selectedKeys) {
    const target = recipientByKey.get(key)!;
    const meta = HANDOVER_RECIPIENT_META[key];
    // 严格按角色最小权限隔离附件：studyPlan 仅给 SSC/HRBP，adminFiles 仅给行政，其余零附件。
    const roleFiles =
      meta.attachmentSlot === "studyPlan"
        ? studyPlanFiles
        : meta.attachmentSlot === "adminFiles"
          ? adminFiles
          : [];
    const attachmentNames = roleFiles.map((f) => f.filename);
    const preview = buildHandoverEmailForRecipient(key, fields, target.name, attachmentNames);
    const sentAt = (deps?.now?.() ?? new Date()).toISOString();
    let status: "sent" | "failed" | "uncertain" = "failed";
    let messageId = "";
    let errorCode = "";
    let errorMessage = "";
    try {
      const outcome = await sender.send({
        to: target.email,
        subject: preview.subject,
        text: preview.text,
        html: preview.html,
        ...(roleFiles.length > 0 ? { attachments: roleFiles } : {}),
      });
      status = outcome.status;
      messageId = outcome.messageId ?? "";
      if (outcome.status !== "sent") {
        errorCode = outcome.reason;
        errorMessage =
          outcome.status === "uncertain"
            ? "SMTP 连接中断，邮件可能已发出，请在发件箱核实后再决定是否重发。"
            : outcome.reason === "rejected"
              ? `邮件服务器拒收（SMTP ${outcome.smtpCode ?? ""}），请核对收件人邮箱。`
              : "邮件发送失败，请检查发件箱授权与网络状态。";
      }
    } catch (error) {
      status = "failed";
      errorCode = error instanceof DomainError ? error.code : "SEND_EXCEPTION";
      errorMessage = error instanceof DomainError ? error.publicMessage : "邮件发送出现异常，请稍后重试。";
    }

    // 审计日志仅保留脱敏发送元数据，绝不写入薪资原文、邮件正文或证件文件二进制。
    const auditMetadata = {
      recipientKey: key,
      recipientRole: meta.roleLabel,
      recipientName: target.name,
      toEmail: target.email,
      subject: preview.subject,
      attachmentNames,
      status,
      messageId,
      errorCode,
      sentAt,
      urgent: fields.urgentOnboarding,
    };
    await runTenantTransaction(db, scope, [
      db
        .prepare(
          `INSERT INTO recruitment_audit_events(account_group_id,id,actor_username,action,entity_type,entity_id,before_snapshot,after_snapshot,metadata,created_at)
           VALUES(?,?,?,?,?,?,'{}','{}',?,?)`,
        )
        .bind(
          scope.accountGroupId,
          crypto.randomUUID(),
          scope.actorUsername,
          AUDIT_ACTION_SEND,
          AUDIT_ENTITY_TYPE,
          ctx.applicationId,
          JSON.stringify(auditMetadata),
          sentAt,
        ),
    ]);

    results.push({
      recipientKey: key,
      recipientName: target.name,
      toEmail: target.email,
      status,
      ...(messageId ? { messageId } : {}),
      ...(errorCode ? { errorCode } : {}),
      ...(errorMessage ? { errorMessage } : {}),
      attachmentNames,
    });
  }

  const history = await loadHistory(db, scope.accountGroupId, ctx.applicationId);
  return {
    sentCount: results.filter((r) => r.status === "sent").length,
    failedCount: results.filter((r) => r.status === "failed").length,
    uncertainCount: results.filter((r) => r.status === "uncertain").length,
    results,
    history,
  };
}
