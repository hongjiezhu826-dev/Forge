import type { FeishuImapAttachment } from "../feishuImap";
import { normalizeFilename } from "../../lib/server/filePolicy";

export function containsResumeKeyword(...values: unknown[]) {
  return values.some(value => typeof value === "string" && value.includes("简历"));
}

const platformName = /智联求职者|智联招聘|猎聘|BOSS\s*直聘|前程无忧|拉勾/iu;
const marketingNotice = /招聘周报|周报更新|推广|活动邀请|验证码|账单|发票|续费|套餐|会员到期|HiredChina|课程|直播|峰会|白皮书/iu;
const applicationSignal = /投递了您的职位|收到一份[\s\S]{0,12}简历|简历编号|来自猎聘的候选人|应聘职位|应聘岗位/u;
const resumeSections = ["工作经历", "求职期望", "求职意向", "教育经历", "教育程度", "基本信息", "工作年限", "目前职位", "期望薪资", "期望年薪", "自我评价", "项目经历", "离职", "在职"];

export function isRecruitmentPlatformEmail(email: string) {
  return /@(?:[a-z0-9-]+\.)*(?:zhaopinmail|zhaopin|lietou-edm|liepin|bosszhipin|51job|lagou)\.com$/i.test(email.trim());
}

export function isRecruitmentPlatformBodyResume({ senderName, senderEmail, subject, bodyText }: {
  senderName: string;
  senderEmail: string;
  subject: string;
  bodyText: string;
}) {
  if (!isRecruitmentPlatformEmail(senderEmail) && !platformName.test(senderName) && !platformName.test(subject)) return false;
  if (marketingNotice.test(subject) || marketingNotice.test(bodyText.slice(0, 300))) return false;
  return bodyText.trim().length >= 80 && applicationSignal.test(bodyText)
    && resumeSections.filter(section => bodyText.includes(section)).length >= 2;
}

export function buildBodyResumeAttachment(messageUid: string, subject: string, bodyText: string): FeishuImapAttachment {
  const cleanText = (value: string) => value.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/gu, "").trim();
  const title = cleanText(subject).replace(/\s+/gu, " ");
  const prefix = "正文简历-";
  const extension = ".txt";
  const basename = title.replace(/[<>:"/\\|?*]/gu, "_").slice(0, 120 - prefix.length - extension.length);
  return {
    id: `${messageUid}:body`,
    filename: normalizeFilename(`${prefix}${basename}${extension}`),
    contentType: "text/plain; charset=utf-8",
    bytes: new TextEncoder().encode(`${title}\n\n${cleanText(bodyText)}`).buffer,
  };
}
