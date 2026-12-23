type Source = "subject" | "body" | "filename";
type Evidence = { title: string; source: Source };
export type MailPosition = { id: string; title: string; status: string; summary?: string; department?: string; business_unit?: string; profile_payload?: string };
export const mailIntentConflict = "投递信息中的岗位不一致，请核对原邮件。";
export const normalizePositionTitle = (value: string) => value.normalize("NFKC").toLowerCase().replace(/\s+/gu, "");
const baseTitle = (value: string) => value.replace(/(?:\([^()]+\))+$/u, "");
const sourceLabel = { subject: "邮件主题明确应聘", body: "邮件正文标明投递岗位", filename: "投递附件名标明岗位" };

export function recruitmentPlatformApplicationSubject(subject: string) {
  const text = subject.normalize("NFKC").trim();
  const zhaopin = /^智联招聘\s*[-–—]\s*([^\r\n]{2,100})\s*[-–—]\s*([^\r\n–—-]{2,80})$/u.exec(text);
  if (zhaopin) return { title: zhaopin[1].trim(), name: zhaopin[2].trim() };
  const liepin = /^(?:【|\[)([^_\]】\r\n]{2,100})_[^_\]】\r\n]{1,40}(?:】|\])\s*([^_\r\n]{2,80})_\s*来自猎聘/u.exec(text);
  if (liepin) return { title: liepin[1].trim(), name: liepin[2].trim() };
}

function evidence(subject: string, body: string, filename: string) {
  const found: Evidence[] = [];
  const add = (value: string, source: Source) => {
    const title = normalizePositionTitle(value.replace(/\s*(?:\((?:来自|来源[:：]?)\s*[^()]{1,80}\)|[【\[]\s*(?:BOSS直聘|猎聘|智联招聘)\s*[\]】])\s*$/iu, ""));
    if (source === "subject" && /^(?:资料|材料|附件|简历|个人简历|信息|登记表)$/u.test(title)) return;
    if (title.length >= 2 && title.length <= 100) found.push({ title, source });
  };
  const cleanSubject = subject.normalize("NFKC").replace(/^\s*(?:【|\[)(?:BOSS直聘|智联招聘|猎聘)(?:】|\])\s*[-,;|]?\s*/iu, "");
  for (const match of cleanSubject.matchAll(/(?:^|[,;|])[ \t]*(?:应聘|申请|投递)(?:岗位|职位)?[ \t]*:?[ \t]*([^,;|【\r\n]+?)[ \t]*(?=$|[,;|【])/gu)) add(match[1], "subject");
  const platformSubject = recruitmentPlatformApplicationSubject(subject);
  if (platformSubject) add(platformSubject.title, "subject");
  const cleanBody = body.normalize("NFKC");
  for (const match of cleanBody.matchAll(/(?:^|\n)[ \t]*(?:平台投递|投递|应聘|申请)(?:岗位|职位)[ \t]*:[ \t]*([^\r\n]{2,100})/gu)) add(match[1], "body");
  for (const match of cleanBody.matchAll(/投递了您的职位\s*「\s*([^」\r\n]{2,100}?)\s*」/gu)) add(match[1], "body");
  for (const match of cleanBody.matchAll(/您正在招聘的\s*([^|\r\n]{2,100}?)\s*\|\s*[^|\r\n]{1,40}?\s*职位\s*,\s*收到一份/gu)) add(match[1], "body");
  // Platform attachments encode [job_city_salary] before the person's name. Ordinary résumé filenames have no such field.
  const platformFile = /^(?:【|\[)([^_\]】]{2,100})_([^_\]】]{1,40})_((?:\d+(?:\.\d+)?[kK万千]?\s*[-~–—至]\s*\d+(?:\.\d+)?\s*[kK万千]|薪资面议|面议)(?:[·•]\d{1,2}薪)?)(?:】|\])\s*\S+/u.exec(filename.normalize("NFKC").trim());
  if (platformFile) add(platformFile[1], "filename");
  if (!found.length) return { intent: null, conflict: false };
  const specific = found.reduce((a, b) => a.title.length >= b.title.length ? a : b);
  const compatible = found.every(item => item.title === specific.title || item.title === baseTitle(specific.title));
  return { intent: compatible ? specific : null, conflict: !compatible };
}

export function recruitmentMailPositionIntent(subject: string, body: string, filename = "") {
  return evidence(subject, body, filename).intent;
}

export function applicationBodyFromReason(reason: string) {
  const title = /^邮件正文投递岗位「([^」]+)」。/u.exec(reason)?.[1] || /^邮件正文标明投递岗位：(.+)$/u.exec(reason)?.[1];
  return title ? "投递岗位：" + title : "";
}

export function matchMailPosition<T extends MailPosition>(positions: T[], subject: string, body: string, filename: string): { position?: T; reason: string } {
  const { intent, conflict } = evidence(subject, body, filename);
  if (!intent) return { reason: conflict ? mailIntentConflict : "未找到明确的投递岗位，请核对原邮件。" };
  const title = intent.title;
  const family = positions.filter(job => baseTitle(normalizePositionTitle(job.title)) === baseTitle(title));
  let possible = family.filter(job => normalizePositionTitle(job.title) === title);
  if (!possible.length && family.length) {
    const qualifiers = [...title.matchAll(/\(([^()]+)\)/gu)].map(match => match[1]);
    if (qualifiers.length) {
      possible = family.filter(job => {
        const profile = normalizePositionTitle([job.title, job.business_unit, job.department, job.summary, job.profile_payload].filter(Boolean).join(" "));
        return qualifiers.every(q => {
          const sector = q.endsWith("行业") ? q.slice(0, -2) : q === "制造业" ? "制造" : "";
          return profile.includes(q) || (sector.length >= 2 && profile.includes(sector));
        });
      });
    }
    if (!possible.length) return { reason: family.every(job => job.status === "paused") ? "投递岗位已暂停，保留原投递信息。" : "岗位名称带有限定条件，请核对地点或职责。" };
  }
  const active = possible.filter(job => job.status === "active");
  if (active.length === 1) return { position: active[0], reason: sourceLabel[intent.source] + "：" + active[0].title };
  if (active.length > 1) return { reason: "有多个同名在招岗位，请核对所属部门。" };
  return { reason: possible.some(job => job.status === "paused") ? "投递岗位已暂停，保留原投递信息。" : "没有名称相符的在招岗位，请核对投递意向。" };
}
