import { reference, type MarketPerson, type MarketSource } from "./sourcingResearch";
import { asRecord, comparable, escaped, legalEnding, numberedSource, passages, primaryPage, shortText, type SourcePassage } from "./publicMarketEvidence";

const contactDetail = /[\w.+%-]+@[\w.-]+\.[a-z]{2,}|(?<!\d)\d{7,15}(?!\d)|\+\d(?:[ ()（）-]*\d){7,14}|(?<!\d)0\d{2,3}[- ]\d{7,8}(?!\d)|\(\d{3}\)\s*\d{3}[- ]\d{4}|\bwxid_[a-z0-9_-]+|(?:微信(?:号)?|手机号|电话|邮箱|wechat|whatsapp)\s*(?:[:：]|[a-z0-9])/iu;
const contactsPage = /通讯录|联系人名录|名单及联系方式|招聘联系人|学校联系人|就业办|投递简历|电话黄页|联系方式大全|people finder|contact directory/iu;
const speaker = /嘉宾(?:简介|介绍|履历|阵容|名单)|演讲嘉宾|演讲者(?:介绍|简介)|特邀嘉宾|主讲人(?:简介|介绍)|speaker(?:s|[- /]bio)?(?:\b|\/)|keynote speaker/iu;
const selfProfile = /个人(?:主页|履历|简历|自述|介绍)|我的(?:简历|履历|职业经历)|自我介绍|about me|my (?:bio|career|resume)|personal (?:site|profile|bio)/iu;
const corporateBio = /管理(?:层|团队)|领导(?:班子|团队|介绍)|高管(?:简历|介绍|团队)|(?:董事|监事)(?:会成员|简历|简介)|团队(?:介绍|成员)|高管人员|管理人员|人物(?:履历|简介)|董事会|leadership|management team|executive (?:team|bio)|board of directors|\/(?:team|management|leadership|directors)(?:\/|$)/iu;
const current = /现任|现为|目前(?:担任|任|在|就职)|现(?:就职|担任)|任职至今|至今|在任|currently|to\s+present/iu;
const departed = /已(?:离开|离任|离职)|离职于|离开了|离任于|前员工|former employee|left the company|departed from/iu;
const tenure = /(?:19|20)\d{2}(?:年(?:\d{1,2}月)?|[./-]\d{1,2})?\s*(?:至|到|[-–—~～]|to)\s*((?:19|20)\d{2})(?:年|[./-]\d{1,2})?/iu;
const attribution = /(?:客户|学校|校方|招聘|主办方)(?:代表|联系人|对接人)|(?:采访|访问|拜访|听取|参访).{0,30}(?:总监|经理|负责人)|(?:从未|没有|并未).{0,12}(?:任|就职|工作)|拟(?:聘|任)|提名|推荐|举荐|竞聘|候选人|共同出席|同场出席|一同参加|recruitment contact|candidate for|never worked|nominat(?:ed|ion)|recommended|co-attended/iu;

// Match the relationship, not the presence of three tokens. A modifier outside 〈职〉
// breaks the statement, e.g. 〈人〉担任本公司副〈职〉 or 〈人〉isVice〈职〉.
const org = "(?:〈企〉|我们(?:公司|集团)?|(?:本|该)(?:公司|集团|企业)|公司|集团)";
const appointment = "(?:(?:曾经|曾|现|历|目前|当时|先后|原|后|亦|还)?(?:担任|出任|就任|任职于|任|为|系|是)|(?:previously|currently|formerly)?(?:is|was|servesas|servedas|worksas|workedas|became))";
const roleBoundary = "(?=$|[.。;:()、|]|一职|职务|职位|期间|负责|兼|及|和|并|and|(?:at|of|with)〈企〉)";
const predicate = "(?:(?:在|于|加入|为)"+org+")?"+appointment+"(?:(?:了|本人的|a|an|the))?(?:"+org+"的?)?〈职〉"+roleBoundary;
const rosterTitle = "(?:"+org+"的?〈职〉|〈职〉(?:(?:at|of|with)〈企〉)?)";
const honorific = "(?:先生|女士|博士)?";
const namedAppointment = new RegExp("〈人〉"+honorific+"[:：]?"+predicate,"u");
const impliedAppointment = new RegExp("^(?:本人|他|她|其|he|she)?"+predicate,"u");
const namedRoster = new RegExp("^〈人〉"+honorific+"[|:—-]?"+rosterTitle+"[.。]?$","u");
const impliedRoster = new RegExp("^"+rosterTitle+"[.。]?$","u");
const namedInReverse = new RegExp("^(?:"+org+"的?)?〈职〉(?:一职)?(?:由|为|是|[:：])〈人〉"+honorific+"(?:担任|出任)?[.。]?$","u");
const datePhrase = /(?:自|于|从|在)?(?:19|20)\d{2}(?:年(?:\d{1,2}月(?:\d{1,2}日)?)?|[./-]\d{1,2}(?!\d))?(?:(?:至|到|[-–—~～]|to)(?:19|20)\d{2}(?:年(?:\d{1,2}月)?|[./-]\d{1,2}(?!\d))?)?(?:起|以来|期间)?/gu;
const leadingRank = /(?:副(?:总)?|代理|代行|临时|助理|\b(?:acting|interim|deputy|assistant|senior|vice))[-‐‑–\s]*$/iu;

function sourceCategory(source: MarketSource, person: string) {
  const url = primaryPage(source);
  if (!url || contactsPage.test(source.title) || contactDetail.test(source.title) ||
    /@|%40|[?&](?:phone|email|mobile|wechat)=/iu.test(url.pathname+url.search)) return;
  const labels = source.title + " " + url.pathname;
  if (speaker.test(labels) || speaker.test(source.excerpt.slice(0,200)) && /大会|论坛|峰会|会议|summit|conference/iu.test(labels)) return "speaker";
  if (/\.edu(?:\.[a-z]{2})?$/iu.test(url.hostname)) return;
  if (/^(?:www\.)?linkedin\.com$/iu.test(url.hostname) && /^\/in\/[\w%-]+/iu.test(url.pathname)) return "self";
  if (selfProfile.test(labels) && comparable(source.title + source.excerpt).includes(comparable(person))) return "self";
  if (corporateBio.test(labels)) return "corporate";
}

function validName(value: string) {
  return value.length >= 2 && /^[\p{L}\p{M}·.'’ -]+$/u.test(value) &&
    !/公司|部门|行政|招聘|负责人|联系人|办公室|人力资源|热线|(?:先生|女士|老师)$|^(?:hr(?:bp)?|经理|总监|主管|董事长|人事|创始人|发言人|团队|员工|佚名|某某|联系人|recruiter|hr team|contact|unknown)$/iu.test(value);
}

function roleBelongsTo(text: string, person: string, employer: string, role: string, implied: boolean) {
  if (attribution.test(text) || /〈[人企职]〉/u.test(text)) return false;
  const statement = comparable(text).replaceAll(employer,"〈企〉").replaceAll(person,"〈人〉").replaceAll(role,"〈职〉")
    .replace(datePhrase,"").replace(/^[#*\s]+|[*\s]+$/gu,"");
  return namedAppointment.test(statement) || namedInReverse.test(statement) || namedRoster.test(statement) ||
    implied && (impliedAppointment.test(statement) || impliedRoster.test(statement));
}

function relationship(fact: string, unambiguousSentence: string): MarketPerson["relationship"] {
  if (current.test(fact)) return "current";
  const endYear = tenure.exec(unambiguousSentence)?.[1];
  if (departed.test(fact) || endYear && Number(endYear) < new Date().getUTCFullYear()) return "former";
  return "worked";
}

function employment(pass: SourcePassage, source: MarketSource, name: string, company: string, role: string, category: string) {
  const person = comparable(name), employer = comparable(company), job = comparable(role);
  if (!job || /^(?:人员|员工|前员工|联系人|会员|嘉宾|先生|女士|unknown)$/iu.test(job)) return;
  const exactCompany = new RegExp(escaped(company.normalize("NFKC")), "giu");
  const sentences=pass.quote.normalize("NFKC").split(/[。；;！？!?\n]+/u);
  const titleNamesPerson = comparable(source.title).replaceAll(employer,"").includes(person);
  const quotedStart = pass.before.normalize("NFKC").match(/([^。,;!?\n|]*),\s*$/u)?.[1] ?? "";
  for (const [sentenceIndex,sentence] of sentences.entries()) {
    const protectComma = (value: string) => value.replaceAll(",","\u001e");
    const pieces = sentence.replace(exactCompany, protectComma).replace(new RegExp(escaped(role.normalize("NFKC")), "giu"),protectComma)
      .split(",").map(part=>part.replaceAll("\u001e",","));
    for (let index = 0; index < pieces.length; index++) {
      const fact = pieces[index], key = comparable(fact);
      if (!key.includes(job)) continue;
      const previous = comparable(pieces[index-1] ?? (sentenceIndex===0 ? quotedStart : ""));
      const precedingName = previous === person;
      const continuingSubject = previous.startsWith(person) && !attribution.test(previous) &&
        /^(?:先生|女士)?(?:曾任|历任|曾在|担任|现任|出任)/u.test(previous.slice(person.length));
      const implied = precedingName || continuingSubject || titleNamesPerson && !previous.replace(datePhrase,"");
      if (!roleBelongsTo(fact,person,employer,job,implied)) continue;
      // Shortening a quote must not cut off an acting/deputy modifier or its real subject.
      const boundary=/[。,，；;！？!?\n|]/u;
      const prefix=sentenceIndex===0 && index===0 ? pass.before.split(boundary).at(-1)!.slice(-180) : "";
      const suffix=sentenceIndex===sentences.length-1 && index===pieces.length-1 ? pass.after.split(boundary)[0].slice(0,180) : "";
      if (sentenceIndex===0 && index===0 && key.startsWith(job) && leadingRank.test(pass.before)) continue;
      if (sentenceIndex===sentences.length-1 && index===pieces.length-1 && key.endsWith(job) && /^\s*(?:助理|候选人|长|\bassistant\b)/iu.test(pass.after)) continue;
      if ((prefix || suffix) && !roleBelongsTo(prefix+fact+suffix,person,employer,job,implied)) continue;
      const explicitEmployer = key.includes(employer);
      const companyRoster = category === "corporate" && comparable(source.title).includes(employer) && !legalEnding.test(fact) &&
        !legalEnding.test(pass.before.slice(-140).normalize("NFKC").replace(exactCompany,""));
      if (!explicitEmployer && !companyRoster) continue;
      // Full names can be substrings of branches. Each role must refer to this employer in this clause.
      if (explicitEmployer) {
        const remaining = key.slice(key.indexOf(employer) + employer.length);
        if (/^[\p{Script=Han}]{0,9}(?:分公司|子公司)/u.test(remaining) || legalEnding.test(fact.replace(exactCompany,""))) continue;
      }
      // A conference, project or employer founding date elsewhere in the biography is not tenure.
      const next = pieces[index+1] ?? "";
      const context = /^\s*(?:任职时间|任职期间|任期|在职时间|employment period|tenure)\s*[:：]/iu.test(next) ? fact+" "+next : fact;
      return { relationship:relationship(fact,context), context };
    }
  }
}

export function verifiedProfessionalPeople(rawPeople: unknown, sources: MarketSource[], company: string): MarketPerson[] {
  if (!Array.isArray(rawPeople) || !company?.trim()) return [];
  const result: MarketPerson[] = [], seen = new Set<string>();
  for (const value of rawPeople) {
    const row = asRecord(value);
    if (!row) continue;
    const name = shortText(row.name,70), role = shortText(row.role,95);
    const source = numberedSource(row,sources);
    if (!source || !validName(name) || !role || comparable(shortText(row.company,180)) !== comparable(company)) continue;
    const category = sourceCategory(source,name);
    if (!category) continue;
    for (const pass of passages(source.excerpt,row.quote)) {
      if (contactDetail.test(pass.quote) || contactsPage.test(pass.quote)) continue;
      const fact = employment(pass,source,name,company,role,category);
      if (!fact) continue;
      const key = comparable([name,company,role].join("|"));
      if (seen.has(key)) break;
      const submitted = shortText(row.period,70);
      const period = submitted && /\d{4}/u.test(submitted) && comparable(fact.context).includes(comparable(submitted)) ? submitted : "";
      result.push({ name, company, role, ...(period ? { period } : {}), relationship:fact.relationship, origin:"public", evidence:pass.quote, source:reference(source) });
      seen.add(key);
      break;
    }
  }
  return result;
}
