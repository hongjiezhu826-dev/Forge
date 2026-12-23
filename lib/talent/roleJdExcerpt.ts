/** Extract original JD lines. Normalization is only used to recognize their headings. */
const relevant = /^(?:职责|要求|岗位主要职责|岗位工作职责|岗位任职要求|岗位职责(?:与要求)?|职位职责|工作职责|主要职责|核心职责|职责描述|职责范围|岗位描述|职位描述|工作内容|岗位要求|职位要求|任职要求|任职资格(?:要求)?|任职条件|资格要求|技能要求|能力要求|教育背景|学历要求|经验要求|专业要求|工作经验|加分项|优先条件|job (?:duties|responsibilities|requirements)|(?:key |primary )?responsibilities|(?:preferred |required )?qualifications|requirements|what you(?:'ll| will) do)$/iu;
const unrelated = /^(?:公司(?:简介|介绍|概况)|企业(?:简介|介绍)|岗位名称|岗位信息|基本信息|招聘人数|汇报关系|工作地点|办公地点|工作时间|招聘流程|应聘方式|联系方式|薪资(?:福利|待遇)?|薪酬(?:福利|待遇)?|福利(?:待遇)?|待遇|关于我们|about us|location|benefits|salary|how to apply|compensation)$/iu;
function section(line: string) {
  const label = line.normalize("NFKC").trim().replace(/^[#>*\s]+/u,"")
    .replace(/^(?:第?[一二三四五六七八九十0-9]+[、.)）]\s*|[（(][一二三四五六七八九十0-9]+[)）]\s*)/u,"")
    .replace(/^【([^】]+)】.*/u,"$1").split(/[:：]/u,1)[0].replace(/\*+$/u,"").trim();
  return relevant.test(label) ? "quote" : unrelated.test(label) ? "omit" : undefined;
}
function originalSections(input: string) {
  const document = input.trim();
  if (!document || /^(?:[.。\s\d-]+|暂无(?:要求|描述)?|待(?:补充|完善|确认)|无|n\/?a)$/iu.test(document) || /^由\s*.+\s*导入[，,]\s*等待人工确认[。.]?$/u.test(document)) return "";
  const lines = document.split(/\r?\n/u);
  const sections = lines.map(section);
  if (!sections.includes("quote")) {
    const footer = sections.indexOf("omit");
    if (footer < 0) return document;
    const text = lines.slice(0,footer).join("\n").trim();
    return /负责|熟悉|具备|掌握|承担|编制|维护|核对|经验|responsib|experience|develop|manage/iu.test(text) ? text : "";
  }
  const output: string[] = [];
  let include = false;
  for (const [index, line] of lines.entries()) {
    if (sections[index]) include = sections[index] === "quote";
    if (include) output.push(line);
  }
  return output.some(line=>line.trim() && (!section(line) || /[:：]\s*\S|】\s*\S/u.test(line))) ? output.join("\n").trim() : "";
}
export function jdSourceLabel(title:string, payload:string, excerpt:string) {
  let file = "";
  try {
    const source:unknown=JSON.parse(payload);
    if (source && typeof source==="object" && "sourceFileName" in source && typeof source.sourceFileName==="string")
      file=source.sourceFileName.split(/[\\/]/u).at(-1)?.trim() || "";
  } catch { /* Older records may have only the original summary. */ }
  const first=excerpt.split(/\r?\n/u).find(line=>line.trim() && !section(line))?.trim() || excerpt;
  const hint=file || first;
  return title+" · "+(hint.length>42 ? hint.slice(0,42)+"…" : hint);
}
export function jdFromRecruitmentReason(reason:string) {
  const marked=reason.split(/\r?\n/u).some(line=>section(line)==="quote");
  return marked ? originalSections(reason) : "";
}
export function roleJdExcerpt(payload: string, summary: string): string {
  let fields: Record<string, unknown> = {};
  try {
    const parsed: unknown = JSON.parse(payload);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) fields = parsed as Record<string, unknown>;
  } catch { /* Legacy imports may contain only a summary. */ }
  const narrative = typeof fields.narrative === "string" ? originalSections(fields.narrative) : "";
  if (narrative) return narrative;
  const keys = ["responsibilities", "duties", "requirements", "qualifications", "mustHave", "skills", "preferred", "roleOutcomes"];
  const lines = keys.flatMap(key => {
    const value = fields[key];
    return (Array.isArray(value) ? value : [value]).filter((s): s is string => typeof s === "string" && Boolean(s.trim()));
  });
  return lines.length ? [...new Set(lines)].join("\n").trim() : originalSections(summary);
}
export type RoleJd = {key:string; jobId:string; jobVersion:number; requisitionId:string; requisitionVersion:number; title:string; organization:string; label:string; text:string; digest:string};
export type RoleJdPreview = {sources:RoleJd[]; savedKey:string};
export function selectRoleJd(sources: RoleJd[], preferred: string) {
  return sources.find(source => source.key === preferred) ?? (sources.length === 1 ? sources[0] : undefined);
}
