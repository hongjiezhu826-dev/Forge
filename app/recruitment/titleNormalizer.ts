const FILE_EXTENSION = /\.(?:pdf|docx?|rtf|txt|md)$/i;
const COPY_SUFFIX = /(?:\s*[-_—–]?\s*(?:副本|复制(?:件)?|copy|final|最新版|更新版|\(\d+\)|（\d+）))+\s*$/gi;

function cleanSourceTitle(value: unknown) {
  return typeof value === "string"
    ? value.trim().replace(FILE_EXTENSION, "").replace(COPY_SUFFIX, "").replace(/[_＿]+/g, " ").replace(/\s+/g, " ").trim()
    : "";
}

export function normalizeCandidateName(value: unknown) {
  let candidate = cleanSourceTitle(value)
    .replace(/^\s*[【\[].*?[】\]]\s*/, "")
    .replace(/^\s*(?:候选人|姓名|简历)\s*[:：-]?\s*/i, "")
    .replace(/\s*[-—–|｜]\s*(?:简历|候选人).*$/i, "")
    .replace(/\s*(?:\d+(?:\.\d+)?\s*年(?:经验)?|应聘.*|简历)\s*$/i, "")
    .trim();
  const honorific = candidate.match(/[\u3400-\u9fff·]{1,8}(?:先生|女士)/);
  if (honorific) return honorific[0];
  candidate = candidate.split(/\s*[-—–|｜]\s*|\s{2,}/)[0]?.trim() || "";
  return candidate.slice(0, 80);
}

export function normalizeJobTitle(value: unknown) {
  let title = cleanSourceTitle(value)
    .replace(/^\s*(?:岗位|职位|招聘需求|JD)\s*[:：-]?\s*/i, "")
    .replace(/\s*(?:岗位说明书|职位说明书|招聘需求|职位描述|岗位描述|job description|JD)\s*$/i, "")
    .trim();
  // Only unwrap a title when the *whole* value is enclosed. Removing an
  // isolated closing bracket corrupts valid titles such as
  // “高级前端工程师【测试岗位】”.
  const bracketed = title.match(/^[【\[]([^】\]]+)[】\]]$/);
  if (bracketed) title = bracketed[1].trim();
  return title.slice(0, 160);
}
