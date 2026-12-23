export type MarketSource = { title: string; url: string; date: string; excerpt: string };
export type MarketReference = Omit<MarketSource, "excerpt">;
export type PublicContact = { name: string; title: string; email: string; phone: string; quote: string; source: MarketReference };
export type MarketPerson = {
  name: string; company: string; role: string; period?: string;
  relationship: "former" | "current" | "worked"; origin: "library" | "public";
  evidence: string; source?: MarketReference; candidateId?: string;
};
export type CitySignal = "supply" | "cluster" | "demand" | "reach" | "friction";
export type CityEvidence = { kind: CitySignal; quote: string; source: MarketReference };
export type MarketPeer = {
  name: string;
  business: string;
  verificationLevel?: "verified" | "reference";
  rationale?: string;
  evidence: {
    purpose: "business" | "location";
    kind: "company" | "park" | "association" | "register" | "exhibitor";
    quote: string;
    source: MarketReference;
  }[];
};
export type MarketCity = { name: string; next: string; evidence: CityEvidence[]; companies?: MarketPeer[] };
export type IndustryClusterInsight = {
  city: string;
  clusterName: string;
  rationale: string;
  typicalParks?: string[];
  sourcingTips: string;
};
export type MarketReport = {
  mode: "contacts" | "cities"; asOf: string; company: string; title: string; keywords: string[];
  contacts: PublicContact[]; cities: MarketCity[]; sources: MarketReference[]; analysisAvailable: boolean;
  jobs?: {id:string;title:string;department:string}[]; jobId?:string; needsJob?:boolean; basis?:string;
  industry?: string; needsIndustry?: boolean; industryBasis?: string;
  industryClusterInsights?: IndustryClusterInsight[]; suggestedIndustries?: string[];
  people?: MarketPerson[]; companyChoices?: string[]; publicPeopleAvailable?: boolean;
};

export function publicSourceUrl(input: unknown) {
  if (typeof input !== "string" || input.length > 2048) return "";
  try {
    const url = new URL(input);
    if (!["https:", "http:"].includes(url.protocol) || url.username || url.password || url.port ||
      !url.hostname.includes(".") || /^[\d.]+$/.test(url.hostname) || /(?:\.local|\.internal|\.localhost)$/i.test(url.hostname)) return "";
    return url.href;
  } catch { return ""; }
}

export const reference = ({title, url, date}: MarketSource): MarketReference => ({title, url, date});
const line = (value: unknown, max = 160) => typeof value === "string" ? value.trim().slice(0, max) : "";
const compact = (value: string) => value.normalize("NFKC").toLowerCase().replace(/\s+/gu, "");
const records = (value: unknown): Record<string, unknown>[] =>
  Array.isArray(value) ? value.filter(row => row && typeof row === "object" && !Array.isArray(row)).slice(0, 20) : [];

function cited(row: Record<string, unknown>, sources: MarketSource[]) {
  if (!Number.isInteger(row.source)) return;
  const src = sources[Number(row.source) - 1], quote = line(row.quote, 430);
  if (!src || quote.length < 5 || !compact(src.excerpt + " " + src.title).includes(compact(quote))) return;
  return { src, quote };
}

const companyStem = (s:string) => compact(s).replace(/(?:股份有限公司|有限责任公司|有限公司|集团公司|集团)$/u, "");
const professional = /招聘|人力资源|人事|投递|招募|校园招聘|人才引进|业务联系|商务联系|业务对接|工作邮箱|工作电话|recruit|career|talent acquisition|human resources|business contact|hiring/i;

export function verifiedContacts(input: unknown, sources: MarketSource[], company: string): PublicContact[] {
  const stem = companyStem(company), seen = new Set<string>();
  if (stem.length < 2) return [];
  const result: PublicContact[] = [];
  for (const row of records(input)) {
    const clue = cited(row, sources);
    if (!clue) continue;
    const { src, quote } = clue;
    const snippet=compact(src.excerpt), offset=snippet.indexOf(compact(quote));
    const nearby=offset>=0 ? snippet.slice(Math.max(0,offset-220),offset+compact(quote).length+120) : "";
    if (!(compact(src.title).includes(stem) || nearby.includes(stem)) || !professional.test(src.title + " " + quote)) continue;
    if (/私人号码|私人手机|家庭电话|私人邮箱|求职者简历|紧急联系人|private number|personal cell/i.test(src.title + " " + quote)) continue;
    const email = line(row.email, 254).toLowerCase();
    const phone = line(row.phone, 60);
    const phoneDigits = phone.replace(/[\s()（）.\-]/g, "");
    const listedEmail = /^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(email) && compact(quote).includes(email) ? email : "";
    const generalHotline = /服务热线|客服电话|售后|客服热线|投诉电话|customer service|support hotline/i.test(quote) &&
      !/(?:招聘|校招|人才|人力资源|人事)(?:咨询|联系|服务|部|办公室){0,2}(?:电话|热线)|(?:recruiting|recruitment) hotline/i.test(quote);
    const listedPhone = !generalHotline && /^\+?\d{7,17}$/.test(phoneDigits) && quote.replace(/[\s()（）.\-]/g, "").includes(phoneDigits) ? phone : "";
    if (!listedEmail && !listedPhone) continue;
    const key = listedEmail || phoneDigits;
    if (seen.has(key)) continue;
    seen.add(key);
    const name = line(row.name, 60), title = line(row.title, 75);
    result.push({ name: name && compact(quote).includes(compact(name)) ? name : "公开业务联系人",
      title: title && compact(src.title + quote).includes(compact(title)) ? title : "",
      email: listedEmail, phone: listedPhone, quote, source: reference(src) });
    if (result.length === 4) break;
  }
  return result;
}

/** Some notices list a recruitment mailbox directly, without a named HR contact. */
export function publishedRecruitmentMailboxes(sources:MarketSource[],company:string):PublicContact[] {
  const candidates:Record<string,unknown>[]=[];
  for(const [i,src] of sources.entries()) {
    if(!professional.test(src.title) || !compact(src.title).includes(companyStem(company))) continue;
    const labels=/(?:招聘(?:联系|咨询)?邮箱|校招(?:联系|咨询)?邮箱|简历(?:投递|接收)?邮箱|投递邮箱|简历.{0,6}(?:发至|发送至|投递至)|recruitment email)[\s:\u200b-\u200d：\[(（]*(?:mailto:)?([a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,})/gi;
    for(const match of src.excerpt.matchAll(labels)) {
      candidates.push({source:i+1,quote:match[0],email:match[1],name:"招聘邮箱"});
    }
  }
  return verifiedContacts(candidates,sources,company);
}

export function cityPriority(city:MarketCity) {
  const kinds = new Set(city.evidence.map(clue=>clue.kind));
  if(kinds.has("friction") && !kinds.has("reach")) return 5;
  if(kinds.has("supply") && kinds.has("reach")) return 0;
  if(kinds.has("cluster") && kinds.has("reach")) return 1;
  if(kinds.has("supply")) return 2;
  if(kinds.has("cluster")) return 3;
  return 4;
}

export function verifiedCities(input: unknown, sources: MarketSource[], today: Date): MarketCity[] {
  const results: MarketCity[] = [], names = new Set<string>();
  for (const city of records(input)) {
    const name = line(city.name, 60), cityKey = compact(name.replace(/市$/u, ""));
    if (cityKey.length < 2 || names.has(cityKey)) continue;
    const evidence: CityEvidence[] = [];
    for (const row of records(city.evidence)) {
      const item = cited(row, sources);
      let kind = row.kind as CitySignal;
      if (!item || !["supply","cluster","demand","reach","friction"].includes(kind)) continue;
      const { src, quote } = item;
      if (!compact(src.title + quote).includes(cityKey)) continue;
      if (/^\s*\|/.test(quote) && quote.replace(/[\d\s|.,，%-]/g,"").length<10) continue;
      if(kind==="reach" && /招聘难|招工难|难招|紧缺|供不应求|竞争激烈|人才短缺|严重不足|匹配度极低|shortage|hard to recruit/i.test(quote)) kind="friction";
      if(kind==="reach" && !/协会|对接|联系方式|招聘会|人才市场|服务中心|园区.{0,16}(服务|联络|活动)|供需比|求职.{0,10}(活跃|增长)|意愿|流入|流动|network|association|career fair|mobility/i.test(quote)) continue;
      const stamp = Date.parse(src.date);
      if (Number.isFinite(stamp) && (stamp > +today + 86400000 || +today - stamp > 3 * 366 * 86400000)) continue;
      if (kind==="supply" && /一位|一名|网友称|个人经历|某位/.test(quote)) continue;
      if (kind==="supply" && !/从业(?:人员|人数|规模|结构|群体|分布)|从业者.{0,8}(?:数量|规模|占比|分布|增长)|就业人[员数口]|现有.+人才|人才.{0,12}(?:数量|集聚|集中|占比|流入|流出|流动|净流|存量|规模|超过|达|万[人名])|求职者|求职人数|求职人才|人才储备|从业队伍|workforce|employment rate|number of (?:professionals|employees)/i.test(quote)) {
        if(/招聘|招聘量|岗位需求|用工需求|vacanc|openings/i.test(quote)) kind="demand";
        else if(/产业|企业|园区|集群|集聚|cluster|companies/i.test(quote)) kind="cluster";
        else continue;
      }
      if (evidence.some(prev => prev.source.url === src.url && prev.kind === kind)) continue;
      evidence.push({kind, quote, source:reference(src)});
      if (evidence.length === 4) break;
    }
    if (!evidence.length) continue;
    names.add(cityKey);
    results.push({name, evidence, next:line(city.next, 150)});
    if (results.length === 5) break;
  }
  return results.sort((a,b)=>cityPriority(a)-cityPriority(b));
}
