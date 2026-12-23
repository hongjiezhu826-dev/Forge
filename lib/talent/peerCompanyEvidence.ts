import { reference, type IndustryClusterInsight, type MarketCity, type MarketPeer, type MarketSource } from "./sourcingResearch";
import { asRecord, comparable, escaped, legalEnding, legalName, numberedSource, passages, primaryPage, shortText, type SourcePassage } from "./publicMarketEvidence";

type Evidence = MarketPeer["evidence"][number];
type Kind = Evidence["kind"];
const profile = /官网|官方网站|公司(?:简介|介绍|概况|产品)|关于(?:我们|公司)|联系(?:我们|方式)|主营(?:业务|产品)|产品(?:中心|目录)|生产基地|about|company[- /]profile|products?|contact|locations?|our[- /](?:company|facilities)/iu;
const companyNameLabel = /(?:企业名称|公司名称|company name)\s*[:：|]/iu;
const memberList = /会员(?:名单|介绍|名录|单位|企业|风采)?|理事单位|成员名录|member(?:ship|s)?|directory/iu;
const companyBody = /(?:本公司|我公司|我们|公司)(?:成立|创办|始建|创建|总部|主营|专业|致力|生产|专注|主要从事|主要产品)|公司(?:注册地|地址)|总部(?:地址|位于|设在)|(?:主营|主要)(?:产品|业务)|专业(?:生产|制造|研发|从事)|专注于.{1,40}(?:研发|制造|生产)|产品中心|关于我们|联系我们|注册地址|our (?:company|products|headquarters|facilities)|we (?:manufacture|produce|speciali[sz]e)|registered (?:office|address)/iu;
const entityTitle = /^[\p{L}\p{M}\d\s().'’·（）,&-]{2,130}(?:公司|集团|工厂|总厂|合伙企业|合作社|株式会社|\b(?:Ltd|Inc|Corp|Corporation|LLC|PLC|GmbH|AG|SE)\.?)$/iu;

function sourceKinds(source: MarketSource): Kind[] {
  const url = primaryPage(source);
  if (!url) return [];
  const page = source.title + " " + url.pathname;
  const intro = page + " " + source.excerpt.slice(0, 350);
  const association = /协会|商会|学会|产业联盟|association|chamber|federation/iu;
  // A company commonly lists its memberships on its own About page.
  const publisher = legalEnding.test(source.title) && !/名录|名单|会员单位|参展商|展商|园区|产业园|工业园|开发区|高新区|经开区|协会|商会|association|chamber|exhibitor|member/iu.test(page) ? page : intro;
  const kinds: Kind[] = [];
  const government = /(?:^|\.)gov(?:\.[a-z]{2})?$/iu.test(url.hostname) || /人民政府|市场监督管理局|工商行政管理局|国家企业信用信息公示系统/u.test(page);
  if (government && /名录|企业(?:名单|登记|库|公示|名称|信息|介绍)|园区企业|信用(?:信息|公示)|registr(?:y|ation)|business directory/iu.test(intro)) kinds.push("register");
  if (/园区|产业园|工业园|科技园|开发区|高新区|经开区|示范区|industrial park|science park/iu.test(publisher) &&
    /入驻|园区企业|园内企业|名录|企业(?:名单|库|风采|介绍|展示)|tenant|resident|directory/iu.test(publisher)) kinds.push("park");
  if (association.test(publisher) && (memberList.test(publisher) || association.test(page) && legalEnding.test(source.title))) kinds.push("association");
  if (/展商|参展(?:商|企业|单位)|exhibitors?/iu.test(publisher)) kinds.push("exhibitor");
  const landing = /^\/(?:(?:[a-z]{2}(?:-[a-z]{2})?|m|home)\/?)?(?:index\.[a-z0-9]+)?$/iu.test(url.pathname);
  const named = legalEnding.test(source.title) || legalName(source.title);
  const bodySignals = companyBody.test(source.excerpt) || companyNameLabel.test(source.excerpt);
  const companyPage = profile.test(page) && (named || bodySignals) ||
    bodySignals && (named && (landing || entityTitle.test(source.title.trim())) || landing && legalEnding.test(source.excerpt));
  if (!government && !kinds.length && companyPage) kinds.push("company");
  return kinds;
}

/** The model's one-based source numbers refer to this list, in its original order. */
export function eligiblePeerSources(sources: MarketSource[]) {
  return sources.filter(source => sourceKinds(source).length > 0);
}

function hasCompany(text: string, name: string) {
  return comparable(text).includes(comparable(name));
}

function anotherCompany(text: string, name: string) {
  const spelling = [...comparable(name)].map(escaped).join("\\s*");
  const others = text.normalize("NFKC").replace(new RegExp(spelling, "giu"), " ")
    .replace(/\((?:原名|原|前身为|曾用名)[^()]{2,75}\)/gu, "")
    .replace(/(?:其前身为|曾用名为|原公司名为)[^。，,;；\n]{2,70}?(?:有限公司|股份公司|总厂)(?=[。，,;；\s]|$)/gu,"");
  return legalEnding.test(others);
}

function isNamedEntity(name: string, source: MarketSource) {
  if (name.length < 3 || /^(?:公司|企业|本公司|该公司|集团公司|企业名称|参展企业)$/u.test(name)) return false;
  return legalName(name) || new RegExp("(?:企业名称|公司名称|companyname)[:：|]*" + escaped(comparable(name)) + "(?:[|;；。,，]|$)", "iu")
    .test(comparable(source.excerpt));
}

function corporateHost(source: MarketSource) {
  return new URL(source.url).hostname.toLowerCase().replace(/^www\./u, "");
}

type Citation = { kind: Kind; source: MarketSource; matches: SourcePassage[] };
function citation(value: unknown, sources: MarketSource[]): Citation | undefined {
  const row = asRecord(value);
  if (!row) return;
  const source = numberedSource(row, sources), kind = row.kind as Kind;
  if (!source || !sourceKinds(source).includes(kind)) return;
  const matches = passages(source.excerpt, row.quote);
  if (matches.length) return { source, kind, matches };
}

function identifiesSite(citation: Citation, name: string) {
  const { source, kind } = citation;
  if (kind !== "company" || !hasCompany(source.title + "\n" + source.excerpt, name)) return false;
  if (hasCompany(source.title, name) && !anotherCompany(source.title, name)) return true;
  return !anotherCompany(source.title + "\n" + source.excerpt, name) && profile.test(source.title + " " + new URL(source.url).pathname);
}

function belongsTo(pass: SourcePassage, citation: Citation, name: string, hosts: Set<string>) {
  if (anotherCompany(pass.quote, name)) return false;
  const key = comparable(name), quote = comparable(pass.quote);
  const before = comparable(pass.before.slice(-450));
  const anchor = before.lastIndexOf(key);
  const tail = anchor < 0 ? before : before.slice(anchor + key.length);
  if (citation.kind !== "company" && /主办(?:单位|机构)|承办(?:单位|机构)|指导单位|组委会|网站管理|协会地址|管委会地址|园区运营方|版权所有|copyright/iu.test((quote.includes(key) ? "" : tail)+quote)) return false;
  if (quote.includes(key)) {
    const afterName = quote.slice(quote.indexOf(key) + key.length);
    if (/^[\p{Script=Han}]{0,10}(?:分公司|子公司)/u.test(afterName)) return false;
    return true;
  }
  if (citation.kind !== "company" && legalEnding.test(tail)) return false;
  if (/(?:客户|合作方|合作伙伴|供应商|关联企业|子公司)[:：]?[^。；]{2,65}?(?:有限公司|股份公司|分公司)[^。；]{0,65}$/u.test(tail)) return false;
  if (/(?:客户|合作伙伴|供应商)(?:介绍|信息|名录|地址|名称|[:：])[：:]?[^。；]{0,75}$/u.test(tail)) return false;
  const companyTitle = hasCompany(citation.source.title, name) && !anotherCompany(citation.source.title, name);
  const paragraph = pass.before.split(/\n\s*\n|\n(?=\s*\|)/u).at(-1)!.slice(-450);
  if (anotherCompany(paragraph, name) && (!companyTitle || citation.kind !== "company" || anotherCompany(paragraph.split(/[。；;]/u).at(-1)!,name))) return false;
  if (hasCompany(paragraph, name) && !legalEnding.test(tail)) return true;
  if (companyTitle) return true;
  return citation.kind === "company" && hosts.has(corporateHost(citation.source)) &&
    !anotherCompany(citation.source.title, name) && !anotherCompany(pass.quote + pass.before.slice(-130), name);
}

const genericIndustry = /产业链|解决方案|元器件|零部件|行业|产业|领域|相关|及其|及|与|高端|精密|智能|先进|制造业|制造|生产|研发|销售|技术|设备|装备|产品|材料|配件|服务|系统|工业|加工|专业|核心/gu;
const genericEnglish = /^(?:and|the|of|for|industry|industrial|services?|products?|manufacturing|equipment|technology|systems?)$/iu;
function industryMatches(industry: string, business: string) {
  const text = comparable(business);
  if (text.includes(comparable(industry))) return true;
  const terms = industry.normalize("NFKC").toLowerCase().replace(genericIndustry, " ").match(/[\p{Script=Han}]+|[a-z0-9]+/gu) ?? [];
  return terms.some(term => {
    if (term.length < 2 || genericEnglish.test(term)) return false;
    if (text.includes(term)) return true;
    if (/^[a-z]{4,}s$/u.test(term) && text.includes(term.replace(/ies$/u,"y").replace(/s$/u,""))) return true;
    if (!/^[\p{Script=Han}]{3,}$/u.test(term)) return false;
    // Distinctive product roots also occur in compounds such as 光伏逆变器 / 组串逆变器.
    const size = term.length >= 4 ? 3 : 2;
    for (let i = 0; i <= term.length - size; i++) if (text.includes(term.slice(i, i + size))) return true;
    return false;
  });
}

const externalPlace = /主办方|承办方|会议(?:地点|地址)|主会场|展会(?:地点|地址|位于)|展览(?:地点|地址)|展馆|会展中心|参展地点|园区(?:管委会|地址)|协会(?:地址|总部)|组委会|活动地点|招聘地点|面试地点|客户(?:的|联系|办公)?(?:地址|总部)|venue|organizer(?:'s)?\s*address/iu;
const notEstablished = /(?:拟|计划|预计|即将|将要|有望|即将在).{0,18}(?:设|建|落户|迁|投产)|计划中|筹建中|proposed|plans? to|will (?:open|build|establish)/iu;
const addressLabel = /(?:注册地址|注册地|注册住所|住所地?|总部(?:地址|所在地)?|办公(?:地址|地点|地)|企业所在地|所在地|工厂(?:地址|所在地)?|厂址|生产基地(?:地址)?|研发基地|公司地址|通讯地址|联系地址|地址|位于|坐落(?:在|于)?|设在|设于|落户(?:在|于)?|headquartered|headoffice|registered(?:office|address)|based|located|address|headquarters)(?:[:：为,，-]|设在|设于|位于|坐落于|坐落在|在|于|is|in|at)*(?:(?:中国(?:大陆)?|中华人民共和国|china)[,，]?)?(?:[\p{Script=Han}]{2,7}(?:省|自治区))?$/iu;

function locationInQuote(pass: SourcePassage, city: string, name: string) {
  const boundary = /[。；;！？!?\n|]/u;
  const clauses = pass.quote.split(boundary);
  const strip = (s: string) => comparable(s).replaceAll(comparable(name), " ");
  for (const [index, raw] of clauses.entries()) {
    const clause = strip(raw);
    const previous = index === 0 ? strip(pass.before.split(boundary).at(-1)!.slice(-90)) : "";
    const following = index === clauses.length-1 ? strip(pass.after.split(boundary)[0].slice(0,70)) : "";
    if (externalPlace.test(previous+clause+following) || notEstablished.test(previous+clause+following)) continue;
    for (let pos = clause.indexOf(city); pos >= 0; pos = clause.indexOf(city, pos + city.length)) {
      const left = previous + clause.slice(0, pos), right = clause.slice(pos + city.length) + following;
      if (/^(?:省|自治区|路|街|大道|巷|村|镇|乡)/u.test(right)) continue;
      if (addressLabel.test(left) || /^(?:市)?(?:设有|设立了|建有|建成了?|拥有)(?:[\p{Script=Han}]{0,8})(?:工厂|总部|生产基地|研发中心|分公司|办事处)/u.test(right)) return true;
      if (/^(?:市)?[\p{Script=Han}\d-]{1,32}(?:路|街|大道|弄|巷)[\d一二三四五六七八九十-]{1,9}号/u.test(right)) return true;
      if (/\d{1,7}[\p{L}\d-]{1,45}(?:road|street|drive|avenue|boulevard|lane|rd\.?|st\.?|ave\.?),$/iu.test(left) && /^,?[a-z]{2}\d{5}(?:-\d{4})?\b/iu.test(right)) return true;
      if (/^(?:市)?(?:工厂|生产基地|总部|研发中心|分公司)(?:地址|位于|投产|成立|设立|落成|建成|启用|[:：])/u.test(right)) return true;
    }
  }
  return false;
}

function directoryCityCell(pass: SourcePassage, city: string, name: string) {
  const line = pass.before.split("\n").at(-1)! + pass.quote + pass.after.split("\n")[0];
  if (line.includes("\n") || !/[|\t]/u.test(line) || !hasCompany(line, name)) return false;
  const cells = (row: string) => row.replace(/^\s*\||\|\s*$/gu,"").split(/[|\t]/u).map(part=>part.trim());
  const row = cells(line);
  const preceding = pass.before.split("\n").slice(0,-1).reverse();
  for (const earlier of preceding) {
    if (!earlier.trim()) break;
    const header = cells(earlier);
    const col = header.findIndex(cell => /^(?:城市|所在地(?:区)?|所在城市|企业所在地|注册地址|公司地址|办公地址|总部所在地|生产基地|住所|city|headquarters|registered address)$/iu.test(cell));
    if (col >= 0 && header.length === row.length) return comparable(row[col]).includes(city);
  }
  return false;
}

function verifiedPeer(value: unknown, city: string, sources: MarketSource[], industry: string): MarketPeer | undefined {
  const row = asRecord(value);
  if (!row) return;
  const name = shortText(row.name, 150), business = shortText(row.business, 180);
  const product = citation(row.businessEvidence, sources), location = citation(row.locationEvidence, sources);
  if (!name || !business || !product || !location || !isNamedEntity(name, product.source) && !isNamedEntity(name, location.source)) return;
  const hosts = new Set([product, location].filter(clue => identifiesSite(clue, name)).map(clue => corporateHost(clue.source)));
  const businessPass = product.matches.find(pass => {
    if (!belongsTo(pass, product, name, hosts)) return false;
    return pass.quote.split(/[。；;！？!?\n|]/u).some(part => {
      const fact = comparable(part).replaceAll(comparable(name),"");
      return fact.includes(comparable(business)) && industryMatches(industry,fact) &&
        !/(?:客户|合作伙伴|供应商)(?:的)?(?:主营|主要产品|生产|专注)|customer(?:'s)?mainproducts|不(?:再)?(?:从事|生产|制造|经营)/iu.test(fact);
    });
  });
  const place = location.matches.find(pass => {
    const quote = comparable(pass.quote).replaceAll(comparable(name),"");
    return quote.includes(city) && belongsTo(pass, location, name, hosts) &&
      (locationInQuote(pass, city, name) || !externalPlace.test(pass.quote) && directoryCityCell(pass, city, name));
  });
  if (!businessPass || !place) return;
  return { name, business, evidence: [
    { purpose:"business",kind:product.kind,quote:businessPass.quote,source:reference(product.source) },
    { purpose:"location",kind:location.kind,quote:place.quote,source:reference(location.source) },
  ] };
}

export function verifiedPeerClusters(rawCities: unknown, sources: MarketSource[], industry: string): MarketCity[] {
  if (!Array.isArray(rawCities) || !industry?.trim()) return [];
  const eligible = eligiblePeerSources(sources), cities = new Map<string,{ name: string; peers: Map<string,MarketPeer> }>();
  for (const value of rawCities) {
    const row = asRecord(value), name = shortText(row?.name,60), key = comparable(name.replace(/市$/u,""));
    if (key.length < 2 || /(?:省|自治区|街道|乡|镇|村|开发区|工业园|新区|区|县)$/u.test(name) || !Array.isArray(row?.companies)) continue;
    const entry = cities.get(key) ?? { name, peers:new Map<string,MarketPeer>() };
    for (const candidate of row.companies) {
      const peer = verifiedPeer(candidate, key, eligible, industry);
      if (peer && !entry.peers.has(comparable(peer.name))) entry.peers.set(comparable(peer.name),peer);
    }
    if (entry.peers.size) cities.set(key,entry);
  }
  return [...cities.values()].sort((a,b) => b.peers.size-a.peers.size).map(({ name, peers }) => {
    const companies = [...peers.values()];
    return { name, companies, next: companies.length === 1 ? "目前仅核实 1 家，可先核对该企业的目标岗位。" : "可按主营业务逐家核对目标岗位。",
      evidence: companies.length > 1 ? companies.map(peer => ({ kind:"cluster" as const, quote:peer.evidence[1].quote, source:peer.evidence[1].source })) : [] };
  });
}

const cityKey = (name: string) => comparable(name).replace(/市$/u, "");
function rows(value: unknown): Record<string, unknown>[] {
  if (!Array.isArray(value)) return [];
  return value.map(asRecord).filter(row => row !== undefined);
}
const advisoryCity = (value: unknown) => {
  const name = shortText(value, 60);
  const key = cityKey(name);
  return key.length >= 2 && /^[\p{L}][\p{L}\s·.'-]*$/u.test(name.normalize("NFKC")) &&
    !/(?:省|自治区|街道|乡|镇|村|开发区|工业园|新区|区|县)$/u.test(key) ? name : "";
};

export function buildCitySourcingAdvisory(raw: unknown, verifiedCities: MarketCity[]): {
  industryClusterInsights: IndustryClusterInsight[];
  cities: MarketCity[];
} {
  const output = asRecord(raw);
  const insights = new Map<string, IndustryClusterInsight>();
  for (const row of rows(output?.industryClusterInsights)) {
    const city = advisoryCity(row.city);
    const key = cityKey(city);
    const clusterName = shortText(row.clusterName, 120);
    const rationale = shortText(row.rationale, 420);
    const sourcingTips = shortText(row.sourcingTips, 420);
    if (!city || !clusterName || !rationale || !sourcingTips || insights.has(key)) continue;
    const parks = Array.isArray(row.typicalParks) ? row.typicalParks : [];
    const typicalParks = [...new Set(parks.map(park => shortText(park, 120)).filter(Boolean))];
    insights.set(key, { city, clusterName, rationale, sourcingTips, ...(typicalParks.length ? { typicalParks } : {}) });
    if (insights.size === 5) break;
  }

  const cities = new Map<string, { city: MarketCity; companies: Map<string, MarketPeer> }>();
  for (const city of verifiedCities) {
    const key = cityKey(city.name);
    const entry = cities.get(key) ?? { city, companies: new Map<string, MarketPeer>() };
    for (const peer of city.companies ?? []) {
      const name = comparable(peer.name);
      if (!entry.companies.has(name)) entry.companies.set(name, { ...peer, verificationLevel: "verified" });
    }
    cities.set(key, entry);
  }
  for (const row of rows(output?.cities)) {
    const name = advisoryCity(row.name);
    if (!name) continue;
    const key = cityKey(name);
    const next = insights.get(key)?.sourcingTips ?? shortText(row.next, 420);
    const entry = cities.get(key) ?? { city: { name, next, evidence: [] }, companies: new Map<string, MarketPeer>() };
    for (const candidate of rows(row.companies)) {
      const name = shortText(candidate.name, 150);
      const business = shortText(candidate.business, 180);
      const rationale = shortText(candidate.rationale, 420);
      const key = comparable(name);
      if (!key || !business || !rationale || entry.companies.has(key)) continue;
      entry.companies.set(key, { name, business, rationale, evidence: [], verificationLevel: "reference" });
    }
    if (entry.companies.size) cities.set(key, entry);
  }

  return {
    industryClusterInsights: [...insights.values()],
    cities: [...cities.values()].map(({ city, companies }) => ({ ...city, companies: [...companies.values()] })),
  };
}
