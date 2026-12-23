import { managesTalentDevelopment } from "../talentDevelopmentAccess";
import { revalidateTenantScope } from "../../app/auth/accountGroupContext";
import type { TenantScope } from "../accountGroupTypes";
import { DomainError, expectedHttpError } from "../../lib/server/httpErrors";
import { researchMarket, type ResearchInput } from "../../lib/server/sourcingMarket";
import { withAiKnowledgeContext } from "../../lib/server/aiKnowledgeContext";
import { libraryPeopleForCompany, companyIdentity, libraryEmployerLimit } from "./companyPeople";
import { readMarketBenchmarks } from "./sharedMarketPool";
import type { MarketReport, MarketPerson } from "../../lib/talent/sourcingResearch";
import { directoryFrom, requireMapRole } from "./access";
import { text, type Data } from "./commands";
import { sourcingJobLink } from "./sourcingJobs";

type Job = { id:string;department:string;title:string; summary:string; profile_payload:string };
function jobDetails(job: Job) {
  let profile: unknown;
  try { profile = JSON.parse(job.profile_payload); } catch { profile = undefined; }
  const p = profile && typeof profile === "object" ? profile as Record<string,unknown> : {};
  const lines = ["narrative","responsibilities","requirements","skills","mustHave","qualifications"].flatMap(key=>{
    const value=p[key];
    return typeof value==="string" ? [value] : Array.isArray(value) ? value.filter((v): v is string=>typeof v==="string") : [];
  });
  return [job.title,job.summary,...lines].filter(Boolean).join("，");
}

const cache = new Map<string,{until:number;value:MarketReport}>();
const pending = new Map<string,Promise<MarketReport>>();

export async function lookupSourcingMarket(db:D1Database, scope:TenantScope, body:Data):Promise<MarketReport> {
  await revalidateTenantScope(db,scope);
  if (body.mode!=="contacts" && body.mode!=="cities") throw expectedHttpError("invalid_request");
  const mode=body.mode, roleId=text(body.roleId,160,false), positionId=text(body.positionId,160,!roleId);
  const company=text(body.company,160,mode==="contacts"), requestedTitle=text(body.title,160,false);
  if (mode==="contacts" && company.length<2) throw expectedHttpError("invalid_request");
  let title="",standard="";
  let jobs:Job[]=[];
  let benchmarks:{name:string;reason:string}[]=[];
  const describe=async () => {
    if (roleId) {
      const role=await requireMapRole(db,scope,roleId,"externalManage");
      if(positionId && positionId!==role.orgPositionId) throw expectedHttpError("resource_not_found");
      title=role.title;
      if(mode==="cities") {
        const rows=await db.prepare(`SELECT p.id,p.department,p.title,p.summary,p.profile_payload
          FROM tm_roles r JOIN recruitment_positions p ON p.account_group_id=r.account_group_id AND ${sourcingJobLink("p")}
          WHERE r.account_group_id=? AND r.id=? AND p.deleted_at='' AND p.status='active' ORDER BY p.title,p.id LIMIT 12`)
          .bind(scope.accountGroupId,roleId).all<Job>();
        jobs=rows.results;
        benchmarks=await readMarketBenchmarks(db,scope.accountGroupId,roleId,role.orgPositionId);
        standard=[role.standard,...(role.qualificationStandard?.requirements || [])].filter(Boolean).join("\n");
      }
    } else {
      if(!managesTalentDevelopment(scope.effectiveRole)) throw expectedHttpError("access_denied");
      const position=await db.prepare("SELECT p.label title,c.label center,d.label department "+directoryFrom+" WHERE p.account_group_id=? AND p.kind='position' AND p.status='active' AND p.id=?")
        .bind(scope.accountGroupId,positionId).first<{title:string;center:string;department:string}>();
      if(!position) throw expectedHttpError("resource_not_found");
      title=position.title;
      if(mode==="cities") {
        const rows=await db.prepare("SELECT id,department,title,summary,profile_payload FROM recruitment_positions WHERE account_group_id=? AND title=? AND business_unit=? AND department=? AND deleted_at='' AND status='active' ORDER BY id LIMIT 6")
          .bind(scope.accountGroupId,title,position.center,position.department).all<Job>();
        jobs=rows.results;
        benchmarks=await readMarketBenchmarks(db,scope.accountGroupId,"",positionId);
      }
    }
  };
  await describe();
  const addition=text(body.jd,3500,false), region=text(body.region,80,false), industry=text(body.industry,160,false);
  const jobId=text(body.jobId,160,false);
  const matching=jobs.filter(job=>job.title===(requestedTitle || title));
  const job=jobId ? jobs.find(row=>row.id===jobId) : jobs.length===1 ? jobs[0] : matching.length===1 ? matching[0] : undefined;
  if(jobId && !job) throw expectedHttpError("resource_not_found");
  const choices=jobs.map(({id,title,department})=>({id,title,department}));
  if(mode==="cities" && choices.length>1 && !job && !addition && !industry)
    return {mode,company,title,asOf:new Date().toISOString(),contacts:[],cities:[],sources:[],keywords:[],analysisAvailable:true,jobs:choices,needsJob:true};
  const jd=[addition,job && jobDetails(job),standard].filter(Boolean).join("\n").slice(0,4000);
  const basis=[job && job.title+" 的招聘 JD",standard && "岗位要求",addition && "补充 JD"].filter(Boolean).join("、") || "岗位名称";
  const input:ResearchInput={mode,company,title:job?.title || requestedTitle || title,jd,region,industry,benchmarks};
  const actor={username:scope.actorUsername,role:scope.effectiveRole,accountGroup:scope};
  const key=JSON.stringify([scope.accountGroupId,scope.actorUserId,scope.membershipVersion,scope.actorTokenVersion,roleId || positionId,input]);
  const existing=cache.get(key);
  const decorate=async (report:MarketReport,searchError?:unknown):Promise<MarketReport>=>{
    await revalidateTenantScope(db,scope);
    if(roleId) await requireMapRole(db,scope,roleId,"externalManage");
    if(mode==="cities") return {...report,jobs:choices,jobId:job?.id,basis};
    const library=await libraryPeopleForCompany(db,scope,company,{deepLegacyScan:body.deepLegacyScan===true});
    if(searchError && !library.length) throw searchError;
    const combined:MarketPerson[]=[...library,...(report.people || [])];
    const distinctNames=new Map(combined.map(p=>[companyIdentity(p.company),p.company]));
    const exact=distinctNames.has(companyIdentity(company));
    const ambiguous=distinctNames.size>1 && (!exact || !/(?:公司|集团|limited|ltd\.?|inc\.?)$/iu.test(company));
    const selected=ambiguous ? [] : combined.filter(p=>!exact || companyIdentity(p.company)===companyIdentity(company));
    return {...report,people:[...selected.filter(p=>p.origin==="library").slice(0,libraryEmployerLimit),...selected.filter(p=>p.origin==="public").slice(0,16)],
      companyChoices:ambiguous?[...distinctNames.values()]:[]};
  };
  if(existing && existing.until>Date.now()) return decorate(existing.value);
  const active=pending.get(key);
  const withContext=(request:Record<string,unknown>,phase:string)=>withAiKnowledgeContext(request,actor,{input:{岗位:input.title,行业:industry},surface:"recruitment",phase});
  const finish=(research:Promise<MarketReport>)=>research.then(result=>decorate(result),error=>{
    if(mode!=="contacts" || !(error instanceof DomainError) || !error.code.startsWith("SOURCING_SEARCH_")) throw error;
    return decorate({mode,company,title:input.title,asOf:new Date().toISOString(),sources:[],contacts:[],people:[],cities:[],
      keywords:[],analysisAvailable:false,publicPeopleAvailable:false},error);
  });
  if(active) return finish(active);
  if(pending.size>=12) throw new DomainError({code:"SOURCING_BUSY",status:429,reasonCode:"sourcing_busy",publicMessage:"正在处理其他寻访查询，请稍后重试。"});
  const work=researchMarket(input,undefined,withContext).then(value=>{
    const hasClusterInsights=value.mode==="cities" && Boolean(value.industryClusterInsights?.length);
    const hasVerifiedResults=value.mode==="cities" ? value.cities.some(city=>city.companies?.length)
      : value.publicPeopleAvailable!==false && value.people?.some(person=>person.origin==="public" && person.source?.url);
    if(!value.needsIndustry && !value.needsJob && (hasClusterInsights || value.analysisAvailable && hasVerifiedResults)){
      cache.delete(key);
      if(cache.size>=120) cache.delete(cache.keys().next().value!);
      cache.set(key,{until:Date.now()+20*60000,value});
    }
    return value;
  }).finally(()=>pending.delete(key));
  pending.set(key,work);
  return finish(work);
}
