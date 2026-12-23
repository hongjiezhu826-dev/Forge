import { buildCitySourcingAdvisory, eligiblePeerSources, verifiedPeerClusters } from "../talent/peerCompanyEvidence";
import { type MarketReport, type MarketSource } from "../talent/sourcingResearch";
import { logServerEvent } from "./safeLogger";
import { cleanMarketText, collectSearches, readMarketPages, type MarketModel } from "./sourcingMarketProvider";
import type { ResearchInput } from "./sourcingMarket";

type Industry = { name:string; basis:string; places:string[] };
const objective="优先能够直接核对企业名称、主营产品和所在城市的原始资料：同业企业官网公司简介、园区入驻企业名录、协会会员名录、政府企业名册。排除新闻、通讯稿、招聘会报道、招聘广告、资讯排行和个人论坛。";
const discoveryObjective="优先找可核对企业名称、主营产品和所在城市的企业官网、园区名录、协会档案和政府企业名册，同时查找介绍当地产业链、园区和代表企业的行业研报、产业百科、协会分析及行业资讯。排除招聘广告、个人论坛和资讯排行。";
const generic=/^(?:外贸(?:业务|销售)?员?|国际贸易|销售(?:经理|主管|代表|工程师)?|业务(?:员|经理|主管)?|出口(?:业务|销售)?|客户开发|英语|海外订单跟进|跨境电商运营|招聘|财务|人力资源|办公室|制造业|行业|产品|\d+)$/i;
const suggestedIndustries = ["工业减速机", "锂电池隔膜", "医疗影像设备", "汽车连接器"];
const normalize=(s:string)=>s.normalize("NFKC").replace(/\s+/gu,"").toLowerCase();
function specificIndustry(value: string) {
  const name = normalize(value);
  return !generic.test(name) && !/^(\d)\1{2,}/u.test(name) && /[\p{Script=Han}\p{Script=Latin}].*[\p{Script=Han}\p{Script=Latin}]/u.test(name);
}
function placeNames(value:unknown) {
  return Array.isArray(value) ? [...new Set(value.filter((x):x is string=>typeof x==="string" && /^[\p{L}][\p{L}\s·.-]{1,29}$/u.test(x)))].slice(0,3) : [];
}
function sourceRows(sources:MarketSource[]) {
  return sources.map((s,i)=>({source:i+1,title:s.title,url:s.url,excerpt:s.excerpt}));
}
function distinct(sources:MarketSource[]) {
  return [...new Map(sources.map(s=>[s.url,s])).values()];
}
async function industryFor(input:ResearchInput,model:MarketModel,signal:AbortSignal):Promise<Industry|null> {
  const explicit=cleanMarketText(input.industry || "").trim();
  if (input.industry?.trim() && !specificIndustry(explicit)) return null;
  const benchmarks=input.benchmarks || [];
  const context=[input.jd,...benchmarks.map(b=>b.reason)].filter(Boolean).join("\n");
  const focus=explicit || context.replace(input.title,"").trim();
  let places:string[]=[];
  if (focus && !generic.test(focus) && /\p{L}/u.test(focus)) {
    try {
      const plan=await model('识别实际雇主所属行业或具体产品，并给2至3个可能有同业公司的城市，仅用于发起检索，不作为结论。显式行业优先。岗位名、英语和外贸销售等职责不足以说明雇主卖什么；仅有这类信息时 industry 留空。industry 取输入中一个连续的行业或产品名称，不能用知识库补造。遵守指定地区。JSON {"industry":"输入原词","places":["检索候选城市"]}。',
        {岗位:input.title,明确行业:explicit,JD:input.jd,对标理由:benchmarks.map(b=>b.reason).filter(Boolean),地区:input.region},"sourcing-peer-industry",signal,700);
      places=placeNames(plan.places);
      const industry=typeof plan.industry==="string" ? plan.industry.trim() : "";
      if (!explicit && industry.length<=50 && specificIndustry(industry) && normalize(context).includes(normalize(industry))) {
        return {name:industry,basis:normalize(input.jd).includes(normalize(industry))?"岗位 JD 与要求":"已登记的对标理由",places};
      }
    } catch { /* Explicit input remains usable when keyword planning is unavailable. */ }
  }
  if(explicit) return {name:explicit,basis:"填写的行业或产品",places};
  const names=[...new Set(benchmarks.map(b=>b.name.trim()).filter(n=>n.length>=2))];
  if (!names.length) return null;
  const seeds=names.slice(0,3);
  const evidence=eligiblePeerSources(await collectSearches(seeds.map(n=>n+" 企业官网 公司简介 主营业务 产品"),objective,signal,4));
  if(!evidence.length) return null;
  // A short trade name can identify unrelated businesses. Without a product or a registered legal name, ask HR to disambiguate.
  if(seeds.every(seed=>seed.length<4 && !/公司|集团/.test(seed))) {
    const variants=new Set<string>();
    for(const src of evidence) for(const seed of seeds) {
      for(const token of (src.title+" "+src.excerpt).match(/[\p{L}\d]{2,32}(?:股份有限公司|有限责任公司|有限公司)/gu) || []) {
        if(token.includes(seed)) variants.add(token);
      }
    }
    if(variants.size>1) return null;
  }
  const clue=await model('只从确属输入企业的公司官网或协会企业档案中识别主营业务。company 必须等于一个输入公司名，industry 必须是所引网页内容中的连续原词。同名不同企业、业务分歧或资料不足则留空。候选城市仅供随后查询。JSON {"company":"输入公司名","industry":"主营产品或具体行业","source":1,"places":[]}。',
    {目标公司:seeds,地区:input.region,资料:sourceRows(evidence)},"sourcing-peer-benchmark",signal,850);
  const src=evidence[Number(clue.source)-1], industry=typeof clue.industry==="string"?clue.industry.trim():"", company=typeof clue.company==="string"?clue.company:"";
  if (!src || !seeds.includes(company) || industry.length>60 || !specificIndustry(industry) ||
    !normalize(src.title+src.excerpt).includes(normalize(company).replace(/(?:股份有限公司|有限责任公司|有限公司|集团)$/u,"")) ||
    !normalize(src.title+src.excerpt).includes(normalize(industry))) return null;
  return {name:industry,basis:"对标公司 "+company+" 的公开业务资料",places:placeNames(clue.places)};
}

const extraction='只为指定行业找可核对的当地同业企业。每个公司需要两项依据：其实际业务/产品与目标行业相关，其在城市内有总部、办公点、工厂、经营地址，或位于该市的园区入驻名单。公司名取来源中的全称，业务取连续原文短语，不得用知识库或模型记忆补齐。来源必须是企业官网的简介、基地或联系页、园区入驻企业名录、协会会员单位资料、政府企业名册或正式展商企业档案。禁止新闻、活动报道、招聘会、媒体、排名文章。协会或展览所在城市不能作为企业所在地。两条证据可来自同一页或同一公司两页，quote必须逐字摘取连续原文。若一条原文同时包含公司名、产品和城市最好。留意公司官网页脚的具体地址，可结合标题确定公司。只有符合地区条件的公司。优先同一城市不同公司的成组例子；不要发明企业。JSON {"cities":[{"name":"城市简称","companies":[{"name":"公司名","business":"原文业务短语","businessEvidence":{"source":1,"kind":"company|park|association|register|exhibitor","quote":"原文"},"locationEvidence":{"source":1,"kind":"company|park|association|register|exhibitor","quote":"原文"}}]}]}。';
const advisoryExtraction =
  "依据检索摘要和指定行业、地区整理城市寻访建议，共选最多五座城市，在两个列表中使用同一组城市。行业研报、产业百科、协会资料及行业资讯均可用于研判。" +
  "每城列最多三个园区，用短句说明产业集群与行业的关联、核对雇主与岗位的关键词或渠道，每项说明不超过 80 字。" +
  "每城最多列两家参考企业，仅选摘要明确提及全名且能说明当地业务关联的企业。业务与推荐理由各不超过 60 字，写清待核对事项。" +
  "所有内容均为待核对的寻访线索，勿将研判表述为已核实事实，勿用知识库或模型记忆补造企业、园区或业务。资料不足则留空。不输出来源字段或引文。" +
  '仅返回完整 JSON {"industryClusterInsights":[{"city":"城市","clusterName":"产业集群","rationale":"行业关联说明","typicalParks":["园区"],"sourcingTips":"寻访建议"}],"cities":[{"name":"城市","next":"核对建议","companies":[{"name":"企业全名","business":"相关业务","rationale":"推荐理由及待核对事项"}]}]}。';

async function readCompanies(sources:MarketSource[],industry:Industry,input:ResearchInput,model:MarketModel,signal:AbortSignal) {
  const eligible=eligiblePeerSources(sources);
  if(!eligible.length) return [];
  const output=await model(extraction,{行业:industry.name,寻访地区:input.region,岗位:input.title,资料:sourceRows(eligible)},"sourcing-peer-evidence",signal,6500);
  return verifiedPeerClusters(output.cities,eligible,industry.name);
}

export async function researchPeerCompanies(input:ResearchInput,report:MarketReport,model:MarketModel,signal:AbortSignal) {
  const industry=await industryFor(input,model,signal);
  if (!industry) return {...report,needsIndustry:true,suggestedIndustries};
  report.industry=industry.name;report.industryBasis=industry.basis;report.keywords=[industry.name];
  const subject=[industry.name,cleanMarketText(input.region)].filter(Boolean).join(" ");
  const queries=[subject+" 代表企业 生产厂家 名录",subject+" 产业集群 龙头企业 园区",subject+" 行业协会 会员单位 企业简介 所在地",
    ...industry.places.slice(0,2).map(city=>city+" "+subject+" 同行公司 企业简介 地址")];
  const discover=await collectSearches(queries,discoveryObjective,signal,5);
  const summaries=[...discover];
  let pages=eligiblePeerSources(distinct(discover)).slice(0,15);
  if(pages.length) {
    try {
      const full=await readMarketPages(pages.slice(0,5),signal);
      pages=pages.map(p=>{const body=full.find(f=>f.url===p.url);return body ? {...p,excerpt:p.excerpt+"\n"+body.excerpt} : p;});
    } catch { /* Search excerpts can contain enough evidence on their own. */ }
  }
  try { report.cities=await readCompanies(pages,industry,input,model,signal); }
  catch { report.analysisAvailable=false; }
  if (!report.cities.some(c=>(c.companies?.length || 0)>=2) && !signal.aborted) {
    const places=[...new Set([...report.cities.map(c=>c.name),...industry.places])].slice(0,2);
    const extraQueries=places.length ? places.map(city=>city+" "+subject+" 企业官网 关于我们 生产基地 专业从事 有限公司 地址") :
      [subject+" 企业官网 生产基地 公司简介 公司全称 联系地址"];
    try {
      const extra=await collectSearches(extraQueries,objective,signal,5);
      summaries.push(...extra);
      const eligible=eligiblePeerSources(extra);
      const fresh=eligible.filter(p=>!pages.some(prev=>prev.url===p.url)).slice(0,6);
      if(fresh.length) {
        const all=distinct([...fresh,...pages]).slice(0,18);
        const other=await readCompanies(all,industry,input,model,signal);
        // Keep previously substantiated companies if the second extraction selects a different subset.
        const cityKey=(name:string)=>normalize(name.replace(/市$/u,""));
        const merged=new Map(report.cities.map(city=>[cityKey(city.name),city]));
        for(const city of other) {
          const key=cityKey(city.name), old=merged.get(key);
          if (!old) {merged.set(key,city);continue;}
          const companies=[...new Map([...(old.companies || []),...(city.companies || [])].map(peer=>[normalize(peer.name),peer])).values()];
          const evidence=companies.length<2 ? [] : companies.flatMap(peer=>peer.evidence.filter(e=>e.purpose==="location").map(e=>({kind:"cluster" as const,quote:e.quote,source:e.source})));
          merged.set(key,{...city,companies,evidence,next:companies.length<2 ? "目前核实一家企业，可核对其目标岗位。" : "可逐家核对同类业务和对应岗位。"});
        }
        report.cities=[...merged.values()].sort((a,b)=>(b.companies?.length || 0)-(a.companies?.length || 0));report.analysisAvailable=true;
      }
    } catch { /* Retain any verified city from the first set of primary sources. */ }
  }
  report.sources=[...new Map(report.cities.flatMap(c=>(c.companies || []).flatMap(p=>p.evidence.map(e=>[e.source.url,e.source] as const)))).values()];
  let advisory: unknown;
  if (!signal.aborted && summaries.length) {
    try {
      advisory = await model(advisoryExtraction, {
        行业: industry.name, 寻访地区: input.region, 岗位: input.title, 资料: sourceRows(distinct(summaries)),
      }, "sourcing-peer-advisory", signal, 4800);
    } catch (error) {
      if (!report.cities.length) throw error;
      report.analysisAvailable = false;
      logServerEvent("warn", {
        event: "sourcing.peer.advisory", requestId: crypto.randomUUID(), route: "/api/talent-map/market-research",
        outcome: "failed", reasonCode: signal.aborted ? "sourcing_advisory_interrupted" : "sourcing_advisory_failed",
      });
    }
  }
  const { industryClusterInsights, cities } = buildCitySourcingAdvisory(advisory, report.cities);
  report.industryClusterInsights = industryClusterInsights;
  report.cities = cities;
  return report;
}
