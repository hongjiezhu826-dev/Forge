import { asRecord, comparable, escaped, legalName, numberedSource, primaryPage, shortText } from "../talent/publicMarketEvidence";
import { verifiedProfessionalPeople } from "../talent/professionalPeopleEvidence";
import { type MarketPerson, type MarketReport, type MarketSource } from "../talent/sourcingResearch";
import { cleanMarketText, collectSearches, readMarketPages, marketModel, type MarketModel, type WithMarketKnowledge } from "./sourcingMarketProvider";
import { researchPeerCompanies } from "./peerCompanyMarket";

export type ResearchInput = {
  mode:"contacts"|"cities";company:string;title:string;jd:string;region:string;industry?:string;
  benchmarks?:{name:string;reason:string}[];
};

export async function researchMarket(input:ResearchInput,parent?:AbortSignal,withContext?:WithMarketKnowledge):Promise<MarketReport> {
  const timeout=AbortSignal.timeout(55000);
  const signal=parent ? AbortSignal.any([parent,timeout]) : timeout;
  const model=marketModel(withContext);
  const report:MarketReport={mode:input.mode,company:input.company,title:input.title,asOf:new Date().toISOString(),keywords:[],
    contacts:[],cities:[],sources:[],analysisAvailable:true};
  if(input.mode==="cities") return researchPeerCompanies(input,report,model,signal);
  return researchProfessionals(input,report,model,signal);
}

const peopleInstruction = '只从公开职业资料中找具名人员，核对该人确实受雇于目标公司及具体职务。现任也可有曾任职务；不要把做过某岗位当成离开这家公司。company 字段照录证据支持的雇主全名，特别注意公司官网标题中的全称。目标职务用来排列相关程度，遇到没有人做此职务时仍如实列本人真实岗位。只能引用本人职业主页、企业官网的具名个人履历、公开年报内个人履历或协会/大会的嘉宾专业履历。忽略新闻、招聘公告、招聘HR、招生或公司联系人、人员汇总库。不要个人电话、住址、邮箱、微信、社交账号或生日。不能凭产品合作、同场出席、代理商或转述当作任职。company用原文支持的公司名称，尽量准确全称。quote是能核实人名、职务和雇主之间联系的一段连续原文。former/ current须分别有“曾任/离任/明确结束时间”或“现任/至今”依据，否则用worked。只列少量切合岗位的人，资料不足返回空。JSON {"people":[{"name":"姓名","company":"雇主全称","role":"该公司职务","period":"原文任期或空","relationship":"former|current|worked","source":1,"quote":"原文"}]}。';

async function selectPeople(sources: MarketSource[], company: string, role: string, model: MarketModel, signal: AbortSignal) {
  const response = await model(peopleInstruction, {
    公司: company, 寻访职务: role, 资料: sources.map((s, i) => ({source: i + 1, title: s.title, url: s.url, text: s.excerpt})),
  }, "sourcing-public-work-history", signal, 4200);
  if (!Array.isArray(response.people)) return [];

  const employerSuffix = /(?:集团公司|股份有限公司|有限责任公司|有限公司|集团|ltd\.?|limited|inc\.?)$/iu;
  const target = comparable(company);
  const stem = (value: string) => value.replace(employerSuffix, "");
  const results = new Map<string, MarketPerson>();
  for (const raw of response.people) {
    const row = asRecord(raw);
    if (!row) continue;
    const source = numberedSource(row, sources);
    const suggested = shortText(row.company, 180);
    const employer = comparable(suggested);
    const proposedRole = shortText(row.role, 95);
    if (!source || !proposedRole || !employer || !stem(employer).includes(stem(target))) continue;
    let verifiedEmployer = suggested;
    if (employerSuffix.test(target)) {
      // A short brand name can be expanded only if the original professional source proves the exact employer.
      if (employer !== target && employer !== stem(target)) continue;
      verifiedEmployer = company;
    }

    const proposal = {...row, company: verifiedEmployer};
    let matches = verifiedProfessionalPeople([proposal], sources, verifiedEmployer);
    if (!matches.length) {
      // Recheck the original sentences if the model paraphrased its quotation.
      const original = source.excerpt.split(/(?<=[。！？])|[\r\n]+/u).filter(sentence =>
        sentence.length >= 5 && sentence.length <= 600 && comparable(sentence).includes(comparable(proposedRole)),
      );
      matches = verifiedProfessionalPeople(original.map(quote => ({...proposal, quote: quote.trim()})), sources, verifiedEmployer);
    }
    for (const person of matches) {
      const key = comparable([person.name, person.company, person.role].join("|"));
      if (!results.has(key)) results.set(key, person);
    }
  }
  return [...results.values()].slice(0, 16);
}

// Some official individual biographies name the office holder in the title and describe their role verbatim.
function namedBiographies(sources: MarketSource[], company: string) {
  if (!legalName(company)) return [];
  const proposals: Record<string, unknown>[] = [];
  for (const [index, source] of sources.entries()) {
    const parts = source.title.split(/\s*[-–—|｜]\s*/u).map(part => part.trim());
    if (!parts.some(part => comparable(part) === comparable(company))) continue;
    const name = parts.find(part => part !== company && /^(?:[\p{Script=Han}·]{2,7}|[A-Z][\p{L}'’.-]+(?: [A-Z][\p{L}'’.-]+){1,4})$/u.test(part));
    if (!name) continue;
    const appointment = new RegExp(escaped(name) + "(?:先生|女士)?\\s*(?:曾经|曾|现|后|历|先后)?(?:担任|出任|就任|任)\\s*(?:我们(?:的)?|本公司(?:的)?|本集团(?:的)?)?([\\p{Script=Han}A-Za-z·]{2,38})(?=[。，、,；;！？!?\\s]|$)", "u");
    for (const quote of source.excerpt.split(/(?<=[。！？])|[\r\n]+/u)) {
      const role = appointment.exec(quote)?.[1];
      if (!role || !/(?:经理|总监|主管|主任|总裁|董事|工程师|设计师|研究员|负责人|顾问|会计师|执行官|技术官|财务官|运营官|业务员|专员|部长|总工)$/u.test(role)) continue;
      proposals.push({name, company, role, source: index + 1, quote: quote.trim()});
    }
  }
  return verifiedProfessionalPeople(proposals, sources, company).slice(0, 4);
}

async function researchProfessionals(input: ResearchInput, report: MarketReport, model: MarketModel, signal: AbortSignal) {
  const company = cleanMarketText(input.company), role = cleanMarketText(input.title);
  const purpose = "找有目标公司任职履历的具名专业人士。优先本人公开职业主页、公司官网具名的团队个人简历、协会或大会的公开嘉宾履历。给出该人在目标公司的实际职务与可核实原文。不要新闻、招聘公告、个人联系方式或第三方人员数据库。";
  const found = await collectSearches([
    company + " " + role + " 曾任 任职经历 个人职业主页 履历",
    company + " 曾任 现任 工作经历 行业协会 嘉宾简介 或 企业官网 团队成员个人简介",
  ], purpose, signal, 7);
  let sources = found.filter(source => primaryPage(source));
  report.people = [];
  report.publicPeopleAvailable = true;
  if (sources.length) {
    try {
      report.people = await selectPeople(sources, company, role, model, signal);
    } catch {
      report.analysisAvailable = false;
      report.publicPeopleAvailable = false;
    }
  }
  if (!report.people.length) report.people = namedBiographies(sources, company);
  if (!report.people.length && !signal.aborted && found.length) {
    try {
      const focused = await collectSearches([
        company + " 官网 管理团队 个人简介 职业经历 曾任 担任 " + role,
        company + " 行业专业人士 本人简介 或 企业官网 历任 职务 成员履历",
      ], purpose, signal, 5);
      sources = [...new Map([...sources, ...focused.filter(s => primaryPage(s))].map(s => [s.url, s])).values()].slice(0, 16);
      if (sources.length) {
        const profile = /团队|个人|嘉宾|履历|简历|管理层|领导|team|leadership|people|speakers?|\/in\//iu;
        const ranked = [...sources].sort((a, b) => Number(profile.test(b.title+" "+b.url)) - Number(profile.test(a.title+" "+a.url)));
        const pages = await readMarketPages(ranked.slice(0, 6), signal).catch(() => []);
        const expanded = sources.map(source => {
          const page = pages.find(item => item.url === source.url);
          return page ? {...source, excerpt: source.excerpt + "\n" + page.excerpt} : source;
        });
        report.people = await selectPeople(expanded, company, role, model, signal);
        if (!report.people.length) report.people = namedBiographies(expanded, company);
        report.analysisAvailable = true;
        report.publicPeopleAvailable = true;
      }
    } catch {
      // Keep the result of the completed search when an optional follow-up request fails.
    }
  }
  report.sources = [...new Map(report.people.flatMap(p => p.source ? [[p.source.url, p.source] as const] : [])).values()];
  return report;
}
