import JSZip from "jszip";
import { SaxesParser } from "saxes";
import { buildOfferContract, OFFER_FIELD_KEYS, type FieldKey, type OfferFieldMapping, type TemplateKind } from "../recruitmentOffer/contract";
import { replaceOfferTemplateSlots, type OfferTemplateSlot } from "../recruitmentOffer/templateXml";
import { offerTemplateAssets, previousSocialOfferTemplate } from "./offerTemplateAssets";

export const OFFER_COMPANY = "示例企业";
export const OFFER_TEMPLATE_VERSION = "social-S6-06-20261202-v4";
const PREVIOUS_SOCIAL_VERSION = "social-S6-06-20260930-v3";
const CAMPUS_TEMPLATE_VERSION = "fixed-20260927-company-campus-v2";
const hash = async (bytes: Uint8Array) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", Uint8Array.from(bytes)))].map(byte => byte.toString(16).padStart(2, "0")).join("");
function paragraphText(xml: string): string[] {
  const result: string[] = [], stack: string[] = [];
  let inText = false;
  const parser = new SaxesParser({ xmlns: false });
  parser.on("opentag", tag => { if (tag.name === "w:p") stack.push(""); if (tag.name === "w:t") inText = true; });
  parser.on("text", text => { if (inText && stack.length) stack[stack.length - 1] += text; });
  parser.on("closetag", tag => { if (tag.name === "w:t") inText = false; if (tag.name === "w:p") { const text = stack.pop()!; if (text.trim()) result.push(text); } });
  parser.write(xml).close();
  return result;
}
function dateParts(value: string) {
  if (/[TZ]|[+-]\d{2}:\d{2}$/.test(value) && /(?:Z|[+-]\d{2}:\d{2})$/.test(value)) {
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) throw new Error("日期无效。");
    const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "2-digit", hourCycle: "h23" }).formatToParts(date);
    const get = (key: Intl.DateTimeFormatPartTypes) => parts.find(part => part.type === key)!.value;
    return { date: `${Number(get("year"))}年${Number(get("month"))}月${Number(get("day"))}日`, time: `${Number(get("hour"))}:${get("minute").padStart(2, "0")}` };
  }
  const match = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::\d{2})?)?$/.exec(value);
  if (!match || !Number.isFinite(Date.parse(value.replace(" ", "T")))) throw new Error("日期无效。");
  return { date: `${Number(match[1])}年${Number(match[2])}月${Number(match[3])}日`, time: match[4] ? `${Number(match[4])}:${match[5]}` : "" };
}

export async function renderRecruitmentOffer(input: { templateKind: TemplateKind; values: Partial<Record<FieldKey, string>>; issuedAt: string; templateVersion?: string }) {
  const mapping = Object.fromEntries(OFFER_FIELD_KEYS.map(key => [key, input.values[key] ? key : ""])) as OfferFieldMapping;
  const normalized = buildOfferContract({ templateKind: input.templateKind, mapping,
    fields: Object.entries(input.values).map(([id, value]) => ({ id, name: id, type: "input", value })) });
  const value = (key: FieldKey) => normalized.values[key] ?? "";
  const report = dateParts(value("reportAt")), issued = dateParts(input.issuedAt);
  if (!report.time) throw new Error("录用通知书需明确报到时间。");
  const currentVersion = input.templateKind === "social" ? OFFER_TEMPLATE_VERSION : CAMPUS_TEMPLATE_VERSION;
  const templateVersion = input.templateVersion ?? currentVersion;
  const previousSocial = input.templateKind === "social" && templateVersion === PREVIOUS_SOCIAL_VERSION;
  if (!previousSocial && templateVersion !== currentVersion) throw new Error("无法识别录用通知书的模板版本。");
  const asset = previousSocial ? previousSocialOfferTemplate : offerTemplateAssets[input.templateKind];
  if (!asset) throw new Error("请先配置本单位的录用通知书模板。");
  const source = Uint8Array.from(atob(asset.base64), character => character.charCodeAt(0));
  if (await hash(source) !== asset.sha256) throw new Error("固定模板校验失败。");
  const zip = await JSZip.loadAsync(source);
  const sourceXml = await zip.file("word/document.xml")!.async("string");
  const sourceCompany = input.templateKind === "campus" ? OFFER_COMPANY
    : previousSocial ? "示例企业" : "示例企业";
  const xml = sourceXml.replace(/<w:p(?:\s[^>]*)?>[\s\S]*?<\/w:p>/g, paragraph => {
    const text = paragraphText(paragraph)[0];
    return text?.includes(sourceCompany) ? replaceOfferTemplateSlots(paragraph, [{ paragraph: text,
      replacements: [{ from: sourceCompany, to: value("companyName") }] }]) : paragraph;
  });
  const paragraphs = paragraphText(xml);
  const slots: OfferTemplateSlot[] = [];
  function change(anchor: string, changes: Array<[string, string]>) {
    const matches = paragraphs.filter(text => text === anchor || text.startsWith(anchor));
    if (matches.length !== 1) throw new Error("固定模板段落不唯一。");
    slots.push({ paragraph: matches[0], replacements: changes.map(([from, to]) => ({ from, to })) });
  }
  if (input.templateKind === "social") {
    change("尊敬的     先生/女士：", [["     ", value("candidateName")]]);
    change("经综合评估，公司诚邀您担任", [["________", value("positionTitle")]]);
    change("录用岗位：", [["________", value("positionTitle")]]);
    change("工作汇报对象：", [["________", `${value("department")}-${value("reportTo")}`]]);
    change("工作地点：", [["________", value("workLocation")]]);
    change("请您于 [   年   月   日] 8：00", [["[   年   月   日] 8：00", `${report.date} ${report.time}`]]);
    change("试用期： X 个月。", [[" X ", ` ${normalized.probationMonths} `]]);
    change("试用期薪酬结构：", [["固定工资____", "固定工资" + value("probationBase")], ["绩效工资基数____", "绩效工资基数" + value("probationPerformance")]]);
    change("转正后薪酬结构：", [["固定工资____", "固定工资" + value("regularBase")], ["绩效工资基数____", "绩效工资基数" + value("regularPerformance")]]);
    change("驻外每日津贴：", [["      ", value("overseasDailyAllowance")]]);
    change("6、如有任何疑问或需要协助", [["联系XXX", "联系" + value("contactName")], ["189xxxxxxxx", value("contactPhone")], ["XXX@example.invalid", value("contactEmail")]]);
  } else {
    change("尊敬的         先生/女士：", [["         ", value("candidateName")]]);
    change("部门：", [["           ", value("department")]]);
    change("职位：", [["   管培生                           ", value("positionTitle")]]);
    change("汇报上级：", [["            ", value("reportTo")]]);
    change("工作地点：本岗位的工作地为", [["                   ", value("workLocation")]]);
    change("月薪制，试用期", [["          ", value("probationMonthly")], ["         ", value("regularMonthly")]]);
    change("驻外津贴，", [["      ", value("overseasDailyAllowance")]]);
    change("请您携带以下资料于", [["2026年 7月 1 日 8 : 00", `${report.date} ${report.time}`], ["入职联系人：     ", "入职联系人：" + value("contactName") + " "], ["联系电话：               ", "联系电话：" + value("contactPhone")]]);
    change("2026年4月23日", [["2026年4月23日", issued.date]]);
  }
  let generatedXml = replaceOfferTemplateSlots(xml, slots);
  if (input.templateKind === "social") {
    const originalMailto = 'HYPERLINK &quot;mailto:邮箱pc@example.invalid&quot;';
    if (generatedXml.split(originalMailto).length !== 2) throw new Error("模板邮箱链接校验失败。");
    generatedXml = generatedXml.replace(originalMailto, `HYPERLINK &quot;mailto:${encodeURIComponent(value("contactEmail")).replace("%40", "@").replaceAll("'", "%27")}&quot;`);
  }
  // Preserve the ZIP timestamp so send-time verification reproduces the approved hash.
  zip.file("word/document.xml", generatedXml, { date: zip.file("word/document.xml")!.date });
  const bytes = await zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
  return { bytes, documentHash: await hash(bytes), templateHash: asset.sha256, templateVersion,
    filename: `录用通知书-${value("candidateName").replace(/[\\/\u0000-\u001f]/g, "")}.docx`, paragraphs: paragraphText(generatedXml) };
}
