export type HandoverRecipientKey = "it" | "ssc" | "hrbp" | "admin" | "manager" | "candidate";

export type OnboardingTrack = "headquarters" | "headquarters_transit" | "overseas_direct";

export type HandoverAttachmentSlot = "studyPlan" | "adminFiles";

export type HandoverRecipientMeta = {
  key: HandoverRecipientKey;
  roleLabel: string;
  defaultName: string;
  slaLabel: string;
  scopeNote: string;
  helperNote: string;
  attachmentSlot?: HandoverAttachmentSlot;
  attachmentHint?: string;
  includesSalary: boolean;
};

export type HandoverRecipientConfig = {
  key: HandoverRecipientKey;
  name: string;
  email: string;
};

export type HandoverFormFields = {
  candidateName: string;
  centerName: string;
  departmentName: string;
  positionTitle: string;
  candidatePhone: string;
  englishName: string;
  reportAt: string;
  reportLocation: string;
  salarySummary: string;
  salaryPaymentMethod: string;
  studyPlanText: string;
  workstationArrangement: string;
  onboardingTrack: OnboardingTrack;
  needsVisa: boolean;
  officeSupplyKit: string;
  arrivalTime: string;
  stayDuration: string;
  departureTime: string;
  routeOriginDestination: string;
  visaChecklistNote: string;
  candidateBringItems: string;
  candidateOtherInfo: string;
  urgentOnboarding: boolean;
  urgentStatusNote: string;
};

export type HandoverFieldSource = "offer" | "candidate" | "requisition" | "draft" | "default" | "manual";

export type HandoverSendRecord = {
  id: string;
  recipientKey: HandoverRecipientKey;
  recipientRole: string;
  recipientName: string;
  toEmail: string;
  subject: string;
  attachmentNames: string[];
  status: "sent" | "failed" | "uncertain";
  errorCode: string;
  sentAt: string;
  actorUsername: string;
  urgent: boolean;
};

export type HandoverRecipientPreview = {
  key: HandoverRecipientKey;
  subject: string;
  text: string;
  html: string;
  missingFields: string[];
};

export const HANDOVER_RECIPIENT_ORDER: readonly HandoverRecipientKey[] = [
  "it",
  "ssc",
  "hrbp",
  "admin",
  "manager",
  "candidate",
];

export const HANDOVER_RECIPIENT_META: Record<HandoverRecipientKey, HandoverRecipientMeta> = {
  it: {
    key: "it",
    roleLabel: "IT",
    defaultName: "IT 对接人",
    slaLabel: "报到前 7 天",
    scopeNote: "电脑采买、飞书与邮箱账号开通",
    helperNote:
      "1. 部门与岗位用于电脑采买，必须提供明确信息；2. 手机号码用于飞书账号开通；3. 英文名用于邮箱开通。",
    includesSalary: false,
  },
  ssc: {
    key: "ssc",
    roleLabel: "SSC",
    defaultName: "SSC 对接人",
    slaLabel: "报到前 3 天",
    scopeNote: "所有入职的中国籍员工",
    helperNote: "包含报到安排、薪资结构及发放方式、试用期学习计划表与工位安排。",
    attachmentSlot: "studyPlan",
    attachmentHint: "可附「试用期学习计划表」文件（仅发给 SSC / HRBP）",
    includesSalary: true,
  },
  hrbp: {
    key: "hrbp",
    roleLabel: "HRBP",
    defaultName: "HRBP 对接人",
    slaLabel: "报到前 3 天",
    scopeNote: "直接入职海外人员",
    helperNote: "包含报到安排、薪资结构及发放方式、试用期学习计划表。",
    attachmentSlot: "studyPlan",
    attachmentHint: "可附「试用期学习计划表」文件（仅发给 SSC / HRBP）",
    includesSalary: true,
  },
  admin: {
    key: "admin",
    roleLabel: "行政",
    defaultName: "行政 对接人",
    slaLabel: "报到前 3 天",
    scopeNote: "按入职路径同步办公物资、中转/行程及签证资料",
    helperNote: "邮件自动附带公司住宿标准，不向行政发送薪资信息。",
    attachmentSlot: "adminFiles",
    attachmentHint: "可附身份证正面照片 / 护照首页 / 签证资料（仅发给行政）",
    includesSalary: false,
  },
  manager: {
    key: "manager",
    roleLabel: "对应部门经理",
    defaultName: "对应部门经理",
    slaLabel: "报到前 1 天",
    scopeNote: "同步候选人岗位与报到安排",
    helperNote: "仅同步姓名、中心/部门、岗位、报到时间与报到地点，不含薪资与证件。",
    includesSalary: false,
  },
  candidate: {
    key: "candidate",
    roleLabel: "候选人",
    defaultName: "候选人",
    slaLabel: "报到前 3 天",
    scopeNote: "入职报到须知与携带资料提醒",
    helperNote: "仅向候选人发送报到时间、地点、入职携带资料及其他入职提示。",
    includesSalary: false,
  },
};

export const DEFAULT_OFFICE_SUPPLY_KIT = "办公用品礼包";

export const DEFAULT_CANDIDATE_BRING_ITEMS = [
  "1. 本人有效居民身份证原件；",
  "2. 最高学历、学位证书原件；",
  "3. 个人近期 1 寸白底免冠彩色照片 2 张；",
  "4. 本人有效Ⅰ类银行卡。",
].join("\n");

export const ACCOMMODATION_STANDARD_LINES: readonly string[] = [
  "住宿安排以本单位确认的信息为准。",
];

export const ONBOARDING_TRACK_LABELS: Record<OnboardingTrack, string> = {
  headquarters: "总部所在地报到（中国籍常规）",
  headquarters_transit: "总部所在地中转海外",
  overseas_direct: "直接海外入职",
};

export function defaultSelectedRecipientsForTrack(track: OnboardingTrack): HandoverRecipientKey[] {
  if (track === "overseas_direct") {
    return ["it", "hrbp", "admin", "manager", "candidate"];
  }
  return ["it", "ssc", "admin", "manager", "candidate"];
}

export function isValidHandoverEmail(value: string): boolean {
  const email = value.trim();
  if (!email || email.length > 254) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

export function formatOrgUnit(centerName: string, departmentName: string): string {
  const center = centerName.trim();
  const dept = departmentName.trim();
  if (center && dept) {
    return center === dept ? center : `${center} / ${dept}`;
  }
  return center || dept;
}

export function isMarketingCenter(centerName: string, departmentName: string): boolean {
  return /营销/.test(`${centerName} ${departmentName}`);
}

/** 距预计报到时间不足 3 天（72 小时）时自动触发紧急入职提示。 */
export function computeAutoUrgent(reportAt: string, nowMs = Date.now()): {
  autoUrgent: boolean;
  daysRemaining: number | null;
} {
  const raw = reportAt.trim();
  if (!raw) return { autoUrgent: false, daysRemaining: null };
  const normalized = /^\d{4}-\d{2}-\d{2}$/.test(raw)
    ? `${raw}T09:00:00+08:00`
    : /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(?::\d{2})?$/.test(raw)
      ? `${raw.replace(" ", "T")}${raw.length === 16 ? ":00" : ""}+08:00`
      : raw;
  const parsed = Date.parse(normalized);
  if (!Number.isFinite(parsed)) return { autoUrgent: false, daysRemaining: null };
  const diffMs = parsed - nowMs;
  const days = Math.ceil(diffMs / (24 * 60 * 60 * 1000));
  return {
    autoUrgent: diffMs < 3 * 24 * 60 * 60 * 1000,
    daysRemaining: days,
  };
}

export function formatBeijingReportTime(raw: string): string {
  const value = raw.trim();
  if (!value) return "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return `${value} 09:00`;
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(value)) return value;
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) return value;
  const parts = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(new Date(parsed));
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")} ${get("hour")}:${get("minute")}`;
}

export function formatOfferSalarySummary(
  templateKind: string,
  values: Partial<Record<string, string>>,
): string {
  const parts: string[] = [];
  if (values.probationMonths) {
    parts.push(`试用期 ${values.probationMonths} 个月`);
  }
  if (templateKind === "campus") {
    if (values.probationMonthly) parts.push(`试用期月薪 ${values.probationMonthly} 元`);
    if (values.regularMonthly) parts.push(`转正月薪 ${values.regularMonthly} 元`);
    if (values.salaryMonths) parts.push(`年薪月数 ${values.salaryMonths} 薪`);
  } else {
    const probationDetail = [
      values.probationBase ? `基本 ${values.probationBase}` : "",
      values.probationPerformance ? `绩效 ${values.probationPerformance}` : "",
    ]
      .filter(Boolean)
      .join(" + ");
    if (probationDetail) {
      const total = values.probationMonthly ? `（合计 ${values.probationMonthly} 元/月）` : "";
      parts.push(`试用期：${probationDetail}${total}`);
    } else if (values.probationMonthly) {
      parts.push(`试用期月薪 ${values.probationMonthly} 元`);
    }
    const regularDetail = [
      values.regularBase ? `基本 ${values.regularBase}` : "",
      values.regularPerformance ? `绩效 ${values.regularPerformance}` : "",
    ]
      .filter(Boolean)
      .join(" + ");
    if (regularDetail) {
      const total = values.regularMonthly ? `（合计 ${values.regularMonthly} 元/月）` : "";
      parts.push(`转正后：${regularDetail}${total}`);
    } else if (values.regularMonthly) {
      parts.push(`转正月薪 ${values.regularMonthly} 元`);
    }
  }
  if (values.overseasDailyAllowance && Number(values.overseasDailyAllowance) > 0) {
    parts.push(`驻外补贴 ${values.overseasDailyAllowance} 元/天`);
  }
  return parts.join("；");
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function nl2br(value: string): string {
  return escapeHtml(value).replace(/\r\n|\r|\n/g, "<br/>");
}

type HandoverItem = { label: string; value: string };

/**
 * 严格按最小权限隔离生成单个接收方的邮件正文与缺失项检查：
 * - IT / 行政 / 部门经理 / 候选人 绝不包含薪资结构；
 * - 只有行政可获知证件照片/护照/签证等行政专属内容与住宿标准；
 * - 只有 SSC / HRBP 可获知薪资结构与试用期学习计划表。
 */
export function buildHandoverEmailForRecipient(
  key: HandoverRecipientKey,
  fields: HandoverFormFields,
  recipientName: string,
  attachmentNames: readonly string[] = [],
): HandoverRecipientPreview {
  const meta = HANDOVER_RECIPIENT_META[key];
  const orgUnit = formatOrgUnit(fields.centerName, fields.departmentName);
  const candidateName = fields.candidateName.trim();
  const positionTitle = fields.positionTitle.trim();
  const reportAt = fields.reportAt.trim();
  const reportLocation = fields.reportLocation.trim();
  const candidatePhone = fields.candidatePhone.trim();
  const urgentPrefix = fields.urgentOnboarding ? "[紧急入职] " : "";
  const missingFields: string[] = [];
  const items: HandoverItem[] = [];
  const notes: string[] = [];

  const pushRequired = (label: string, value: string, missingLabel?: string) => {
    const trimmed = value.trim();
    if (!trimmed) missingFields.push(missingLabel ?? label);
    items.push({ label, value: trimmed || "待补充" });
  };

  if (key === "it") {
    pushRequired("候选人姓名", candidateName);
    pushRequired("入职中心/部门", orgUnit);
    pushRequired("入职岗位", positionTitle);
    pushRequired("手机号码", candidatePhone);
    const marketing = isMarketingCenter(fields.centerName, fields.departmentName);
    if (marketing) {
      pushRequired("英文名（营销中心必填）", fields.englishName, "英文名（营销中心人员）");
    } else if (fields.englishName.trim()) {
      items.push({ label: "英文名", value: fields.englishName.trim() });
    } else {
      items.push({ label: "英文名", value: "非营销中心，使用姓名首字母缩写开通邮箱" });
    }
  } else if (key === "ssc" || key === "hrbp") {
    pushRequired("候选人姓名", candidateName);
    pushRequired("入职中心/部门", orgUnit);
    pushRequired("入职岗位", positionTitle);
    pushRequired("手机号码", candidatePhone);
    pushRequired("报到时间", reportAt);
    pushRequired("报到地点", reportLocation);
    const salaryCombined = [
      fields.salarySummary.trim(),
      fields.salaryPaymentMethod.trim() ? `发放方式：${fields.salaryPaymentMethod.trim()}` : "",
    ]
      .filter(Boolean)
      .join("；");
    pushRequired("薪资结构及金额、发放方式", salaryCombined, "薪资结构及金额、发放方式");
    const studyPlanValue = [
      fields.studyPlanText.trim(),
      attachmentNames.length > 0 ? `已附文件：${attachmentNames.join("、")}` : "",
    ]
      .filter(Boolean)
      .join("；");
    pushRequired("试用期学习计划表", studyPlanValue, "试用期学习计划表（文字或附件）");
    if (key === "ssc") {
      pushRequired("工位安排", fields.workstationArrangement);
    }
  } else if (key === "admin") {
    items.push({ label: "入职路径", value: ONBOARDING_TRACK_LABELS[fields.onboardingTrack] });
    pushRequired("候选人姓名", candidateName);
    pushRequired("入职中心/部门", orgUnit);
    pushRequired("入职岗位", positionTitle);
    if (fields.onboardingTrack === "headquarters") {
      if (reportAt) items.push({ label: "报到时间", value: reportAt });
      if (reportLocation) items.push({ label: "报到地点", value: reportLocation });
      pushRequired(
        "总部所在地报到物资",
        fields.officeSupplyKit.trim() || DEFAULT_OFFICE_SUPPLY_KIT,
        "总部所在地报到办公用品礼包",
      );
    } else if (fields.onboardingTrack === "headquarters_transit") {
      pushRequired("手机号码", candidatePhone);
      pushRequired("抵达时间", fields.arrivalTime);
      pushRequired("停留时长", fields.stayDuration);
      items.push({
        label: "身份证正面照片",
        value: attachmentNames.length > 0 ? `已附文件：${attachmentNames.join("、")}` : "待补充附件",
      });
      if (attachmentNames.length === 0) missingFields.push("身份证正面照片附件");
    } else {
      pushRequired("出发时间", fields.departureTime);
      pushRequired("起止地", fields.routeOriginDestination);
      items.push({
        label: "护照首页",
        value: attachmentNames.length > 0 ? `已附文件：${attachmentNames.join("、")}` : "待补充附件",
      });
      if (attachmentNames.length === 0) missingFields.push("护照首页附件");
    }
    if (fields.needsVisa) {
      pushRequired(
        "签证办理资料说明",
        fields.visaChecklistNote.trim() || (attachmentNames.length > 0 ? "详见附件签证资料清单" : ""),
        "签证办理资料清单说明",
      );
    }
    notes.push(`【住宿标准】\n${ACCOMMODATION_STANDARD_LINES.join("\n")}`);
  } else if (key === "manager") {
    pushRequired("候选人姓名", candidateName);
    pushRequired("入职中心/部门", orgUnit);
    pushRequired("入职岗位", positionTitle);
    pushRequired("报到时间", reportAt);
    pushRequired("报到地点", reportLocation);
  } else {
    pushRequired("报到时间", reportAt);
    pushRequired("报到地点", reportLocation);
    pushRequired(
      "入职携带资料",
      fields.candidateBringItems.trim() || DEFAULT_CANDIDATE_BRING_ITEMS,
      "入职携带资料",
    );
    if (fields.candidateOtherInfo.trim()) {
      items.push({ label: "其他信息", value: fields.candidateOtherInfo.trim() });
    }
  }

  const subject =
    key === "candidate"
      ? `${urgentPrefix}入职报到须知｜${positionTitle || "录用岗位"} - ${candidateName || "候选人"}`
      : `${urgentPrefix}新员工入职前信息交接｜${candidateName || "候选人"}（${positionTitle || "待定岗位"}）- ${meta.roleLabel}`;

  const greeting =
    key === "candidate"
      ? `${candidateName || "您好"}，您好：`
      : `${recipientName.trim() || meta.defaultName}，您好：`;

  const intro =
    key === "candidate"
      ? `欢迎您即将加入公司（岗位：${positionTitle || "待确认"}${orgUnit ? `，部门：${orgUnit}` : ""}）。以下为您的入职报到安排与携带资料清单，请提前核对：`
      : `候选人 ${candidateName || "（待补）"} 已确认接受录用通知，现按「入职前信息交接清单」同步您负责环节所需信息：`;

  const urgentStatus = fields.urgentOnboarding && key !== "candidate" ? fields.urgentStatusNote.trim() : "";
  const candidateClosing = key === "candidate"
    ? "如您对报到安排或携带资料有任何疑问，欢迎直接回复本邮件与招聘 HR 联系。"
    : "";

  const textLines: string[] = [greeting, "", intro, ""];
  if (urgentStatus) {
    textLines.push(`当前入职确认状态：${urgentStatus}`, "");
  }
  items.forEach((item, index) => {
    textLines.push(`${index + 1}. ${item.label}：${item.value}`);
  });
  if (attachmentNames.length > 0 && key !== "candidate" && key !== "it" && key !== "manager") {
    textLines.push("", `随信附件（${attachmentNames.length} 个）：${attachmentNames.join("、")}`);
  }
  if (notes.length > 0) {
    textLines.push("", ...notes);
  }
  if (candidateClosing) {
    textLines.push("", candidateClosing);
  }

  const urgentBannerHtml = urgentStatus
    ? `<div style="margin:16px 0;padding:12px 14px;border-left:4px solid #b45309;background:#fffbeb;color:#78350f;border-radius:6px;font-size:13px;line-height:1.6;">
        <strong>当前入职确认状态：</strong>${nl2br(urgentStatus)}
      </div>`
    : "";

  const rowsHtml = items
    .map(
      (item) => `<tr>
        <td style="padding:10px 12px;border-bottom:1px solid #e7e2d8;background:#faf8f4;color:#57534e;font-weight:600;width:180px;vertical-align:top;">${escapeHtml(item.label)}</td>
        <td style="padding:10px 12px;border-bottom:1px solid #e7e2d8;color:#1c1917;vertical-align:top;line-height:1.6;">${nl2br(item.value)}</td>
      </tr>`,
    )
    .join("");

  const notesHtml = notes
    .map(
      (note) =>
        `<div style="margin-top:14px;padding:12px 14px;background:#f7f5f0;border:1px solid #e7e2d8;border-radius:8px;color:#44403c;font-size:13px;line-height:1.65;">${nl2br(note)}</div>`,
    )
    .join("");

  const html = `<!DOCTYPE html><html lang="zh-CN"><body style="margin:0;padding:24px;background:#f5f2eb;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI','PingFang SC','Microsoft YaHei',sans-serif;color:#1c1917;">
    <div style="max-width:680px;margin:0 auto;background:#ffffff;border:1px solid #e7e2d8;border-radius:12px;padding:24px 28px;">
      <div style="font-size:12px;color:#78716c;letter-spacing:0.04em;margin-bottom:6px;">${
        key === "candidate" ? "入职报到通知" : `入职前信息交接清单 · ${escapeHtml(meta.roleLabel)}`
      }</div>
      <h2 style="margin:0 0 12px;font-size:18px;color:#1c1917;">${escapeHtml(subject)}</h2>
      <p style="margin:0 0 10px;font-size:14px;line-height:1.65;">${escapeHtml(greeting)}</p>
      <p style="margin:0 0 14px;font-size:14px;line-height:1.65;color:#44403c;">${escapeHtml(intro)}</p>
      ${urgentBannerHtml}
      <table style="width:100%;border-collapse:collapse;border:1px solid #e7e2d8;font-size:14px;">${rowsHtml}</table>
      ${notesHtml}
      ${candidateClosing ? `<p style="margin:18px 0 0;font-size:13px;color:#78716c;line-height:1.6;">${candidateClosing}</p>` : ""}
    </div>
  </body></html>`;

  return {
    key,
    subject,
    text: textLines.join("\n"),
    html,
    missingFields,
  };
}
