"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowUpRight, ChevronDown, MapPin, Plus, Search } from "lucide-react";
import { ChoiceSelect } from "../components/ui/ChoiceSelect";
import { Field } from "../components/ui/Field";
import { publicSourceUrl } from "../../lib/talent/sourcingResearch";
import { Button } from "../components/ui/Button";
import { MapRecordDialog } from "./MapRecordDialog";
import { mapFetch, message, useCommandKey } from "./client";
import type { MarketPeer, MarketPerson, MarketReport } from "../../lib/talent/sourcingResearch";
import "./market-research.css";

type Scope = {positionId?:string;roleId?:string;title:string};
type Query = Scope & {mode:"contacts"|"cities"; company?:string; industry?:string; jd?:string;region?:string;jobId?:string;deepLegacyScan?:boolean};
const endpoint="/api/talent-map/market-research";

function useResearch(input:Query, enabled:boolean, delay:number) {
  const key=JSON.stringify(input);
  const scope=JSON.stringify([input.mode,input.positionId,input.roleId,input.title]);
  const [attempt,retry]=useState(0);
  const [result,setResult]=useState<{key:string;scope:string;attempt:number;report:MarketReport}>();
  const [failure,setFailure]=useState<{key:string;attempt:number;error:string}>();
  useEffect(()=>{
    if (!enabled) return;
    const abort=new AbortController();
    const timer=window.setTimeout(()=>{
      mapFetch<MarketReport>(endpoint,JSON.parse(key),abort.signal)
        .then(report=>{
          if (!abort.signal.aborted) { setResult({key,scope,attempt,report}); setFailure(undefined); }
        })
        .catch(error=>{if(!abort.signal.aborted)setFailure({key,attempt,error:message(error)});});
    },delay);
    return ()=>{clearTimeout(timer);abort.abort();};
  },[key,scope,enabled,delay,attempt]);
  const previous=enabled && result?.key===key ? result : undefined;
  const error=enabled && failure?.key===key && failure.attempt===attempt ? failure.error : undefined;
  const report=!error && previous?.attempt===attempt ? previous.report : undefined;
  return { report, previous:previous?.report, error, loading:enabled && !error && !report, retry:()=>retry(n=>n+1),
    jobs:enabled && result?.scope===scope ? result.report.jobs : undefined };
}

const relationships = { former:"曾任职", current:"现任职", worked:"有任职记录" };

function PeopleList({title,people}:{title:string;people:MarketPerson[]}) {
  if (!people.length) return null;
  return <div className="tm-market-person-group"><h4>{title}</h4>
    <ul>{people.map(person=>{
      const library = person.origin === "library";
      const href = library ? "/recruitment?" + new URLSearchParams({view:"talents",candidateId:person.candidateId!}) : publicSourceUrl(person.source?.url);
      return <li className="tm-market-person" key={[person.name,person.role,person.company,href].join("|")}>
        <div><strong>{person.name}</strong>{person.role && <span>{person.role}</span>}</div>
        <p>{relationships[person.relationship]} · {person.company}{person.period && " · " + person.period}</p>
        <a className="tm-market-source" href={href} target="_blank" rel="noopener noreferrer"
          aria-label={person.name + (library ? "的人才档案" : "的公开职业资料")}>
          {library ? "查看人才档案" : "查看职业资料"}<ArrowUpRight size={13} aria-hidden="true"/>
        </a>
      </li>;
    })}</ul>
  </div>;
}

export function CompanyResearch({company,title,positionId,roleId,enabled=true,inDialog=false,onChooseCompany}:Scope & {
  company:string; enabled?:boolean; inDialog?:boolean; onChooseCompany:(name:string)=>void;
}) {
  const name = company.trim(), allowed = enabled && name.length>=2;
  const [legacyCompany, setLegacyCompany] = useState("");
  const deepLegacyScan = legacyCompany === name;
  const {report,error,loading,retry} = useResearch({mode:"contacts",company:name,title,positionId,roleId,
    ...(deepLegacyScan && { deepLegacyScan })},allowed,inDialog ? 0 : 1100);
  if (!allowed) return null;
  const choices = report?.companyChoices || [];
  const people = report?.people || [];
  const library = people.filter(p=>p.origin==="library" && p.candidateId);
  const published = people.filter(p=>p.origin==="public" && p.evidence?.trim() && publicSourceUrl(p.source?.url));
  const none = !library.length && !published.length;
  return <section className="tm-market-people" aria-label="有该公司任职经历的人选">
    {!inDialog && <h3><Search size={16} aria-hidden="true"/>有该公司任职经历的人选</h3>}
    {loading && <p role="status">正在查找“{name}”的任职记录…</p>}
    {error && <div className="tm-market-feedback"><p role="alert">{error}</p><Button size="small" onClick={retry}>重新查找</Button></div>}
    {choices.length ? <div className="tm-market-company-choices">
      <p>“{name}”可能对应多家公司，请选择要查的公司。</p>
      {choices.map(choice=><Button key={choice} size="small" onClick={()=>onChooseCompany(choice)}>{choice}</Button>)}
    </div> : <>
      <PeopleList title="人才库档案" people={library}/>
      <PeopleList title="公开职业资料" people={published}/>
      {report && none && <p role="status">{report.publicPeopleAvailable===false ? "人才库中暂未查到该公司的任职记录。" : "尚未找到能核实该公司任职经历的人选。"}</p>}
      {report?.publicPeopleAvailable===false && <div className="tm-market-feedback">
        <p>公开职业资料暂时无法核实。</p><Button size="small" onClick={retry}>重新查找</Button>
      </div>}
    </>}
    {inDialog && !loading && !deepLegacyScan && <Button size="small" variant="quiet" onClick={()=>setLegacyCompany(name)}>深度检索旧简历</Button>}
  </section>;
}

export function CompanyPeopleLookup({company,title,roleId,disabled=false}:{company:string;title:string;roleId:string;disabled?:boolean}) {
  const [query,setQuery] = useState<string | null>(null);
  const [fullName,setFullName] = useState("");
  return <>
    <Button size="small" className="tm-company-people-trigger" aria-haspopup="dialog" aria-expanded={query!==null}
      aria-label={["查任职人选",company,title].join(" · ")} disabled={disabled} onClick={()=>{setFullName("");setQuery(company);}}>
      查任职人选
    </Button>
    {query!==null && <MapRecordDialog title="查任职人选" className="tm-record-dialog--research tm-company-people-dialog" icon={<Search size={19}/>}
      context={<><strong>{query}</strong><span>目标职务 · {title}</span></>} onClose={()=>setQuery(null)}>
      {query.trim().length<2 ? <form className="tm-peer-industry-form" onSubmit={event=>{
        event.preventDefault();if (fullName.trim().length>=2) setQuery(fullName.trim());
      }}>
        <Field label="本次查询的公司全称"><input value={fullName} onChange={event=>setFullName(event.target.value)} required minLength={2} maxLength={160}/></Field>
        <Button type="submit" size="small" disabled={fullName.trim().length<2}>查找人选</Button>
      </form> : <CompanyResearch inDialog company={query} title={title} roleId={roleId} onChooseCompany={setQuery}/>}
      {query!==company && <Button className="tm-company-reselect" size="small" variant="quiet" onClick={()=>setQuery(company)}>重选公司</Button>}
    </MapRecordDialog>}
  </>;
}

const sourceKinds:Record<MarketPeer["evidence"][number]["kind"],string> = {
  company:"企业官网", park:"园区名录", association:"行业协会", register:"企业登记", exhibitor:"参展名录",
};

function verifiedPeer(peer: MarketPeer) {
  if (peer.verificationLevel === "reference") return false;
  const proof = peer.evidence.filter(item => sourceKinds[item.kind] && item.quote?.trim() && publicSourceUrl(item.source.url));
  return proof.some(item => item.purpose === "business") && proof.some(item => item.purpose === "location");
}

function PeerCompany({peer,joined,busy,onAdd}:{peer:MarketPeer;joined:boolean;busy:string;onAdd?:()=>void}) {
  const verified = verifiedPeer(peer);
  const sources = new Map<string,{title:string;kind:string;purposes:Set<"location"|"business">}>();
  for (const item of verified ? peer.evidence : []) {
    const url = publicSourceUrl(item.source.url);
    if (!url || !sourceKinds[item.kind] || !item.quote?.trim()) continue;
    const entry = sources.get(url) || {title:item.source.title,kind:sourceKinds[item.kind],purposes:new Set<"location"|"business">()};
    entry.purposes.add(item.purpose);
    sources.set(url,entry);
  }
  return <li className="tm-peer-company">
    <div className="tm-peer-company-copy">
    <h4>{peer.name}</h4>
    <span className="tm-peer-verification" data-verified={verified}>{verified ? "已联网核实出处" : "行业公开参考 · 建议核验"}</span>
    <p>{peer.business}</p>{peer.rationale && peer.rationale !== peer.business && <p>{peer.rationale}</p>}
    {sources.size > 0 &&
    <div className="tm-peer-sources">
      {Array.from(sources,([url,entry])=>{
        const covered = entry.purposes.size>1 ? "业务与所在地" : entry.purposes.has("location") ? "所在地" : "主营业务";
        return <a key={url} className="tm-market-source tm-peer-source" href={url} target="_blank" rel="noopener noreferrer"
          title={entry.title} aria-label={peer.name + "的" + covered + "出处 · " + entry.title}>
          {entry.kind} · {covered}<ArrowUpRight size={13} aria-hidden="true"/>
        </a>;
      })}
    </div>}
    </div>
    {onAdd && <Button size="small" icon={!joined && <Plus size={14} aria-hidden="true"/>}
      loading={!joined && busy === companyKey(peer.name)} disabled={joined || Boolean(busy)} onClick={onAdd}>
      {joined ? "已加入" : "加入对标公司"}
    </Button>}
  </li>;
}

const companyKey = (name: string) => name.normalize("NFKC").trim().toLocaleLowerCase();

function CityInsights({insights}:{insights:NonNullable<MarketReport["industryClusterInsights"]>}) {
  return <section className="tm-city-insights" aria-label="核心产业带与寻访城市洞察">
    <h3>核心产业带与寻访城市洞察</h3>
    <ul>{insights.map(insight => <li key={JSON.stringify([insight.city, insight.clusterName])}>
      <h4><MapPin size={15} aria-hidden="true"/>{insight.city} · {insight.clusterName}</h4>
      <p>{insight.rationale}</p>
      {!!insight.typicalParks?.length && <ul className="tm-market-pills" aria-label="典型园区">
        {insight.typicalParks.map(park => <li key={park}>{park}</li>)}
      </ul>}
      {insight.sourcingTips && <p className="tm-city-tip"><strong>寻访建议</strong> {insight.sourcingTips}</p>}
    </li>)}</ul>
  </section>;
}

function CityFindings({report,joined,busy,onAdd}:{report:MarketReport;joined:Set<string>;busy:string;onAdd?:(peer:MarketPeer)=>void}) {
  const cities = report.cities.map(city=>({
    name:city.name,
    companies:(city.companies || []).filter(peer => peer.name && peer.business && (peer.verificationLevel === "reference" || verifiedPeer(peer))),
  })).filter(city=>city.companies.length).sort((a,b)=>b.companies.length-a.companies.length);
  if (!cities.length) return <p role="status" className="tm-peer-empty">
    {report.analysisAvailable ? "本次未核实到符合条件的同行企业。可细化产品名称，或扩大寻访地区后再查。" : "暂未完成同行企业核实。可稍后重试。"}
  </p>;
  return <div className="tm-peer-cities">{cities.map(city => {
    const verified = city.companies.filter(verifiedPeer).length;
    const reference = city.companies.length - verified;
    return <article key={city.name} className="tm-peer-city" aria-label={city.name+"的同行企业"}>
      <header><h3><MapPin size={16} aria-hidden="true"/>{city.name}</h3><span>
        {[verified && "本次核实 " + verified + " 家", reference && "公开参考 " + reference + " 家"].filter(Boolean).join(" · ")}
      </span></header>
      <ul>{city.companies.map(peer => <PeerCompany key={peer.name} peer={peer} joined={joined.has(companyKey(peer.name))}
        busy={busy} onAdd={onAdd && (() => onAdd(peer))}/>)}</ul>
    </article>;
  })}</div>;
}

type Criteria = { industry:string; region:string; jd:string };
function CityConditions({applied,suggested,suggestions,needsIndustry,editing,onApply,onCancel}:{
  applied:Criteria; suggested:string; suggestions:string[]; needsIndustry:boolean; editing:boolean; onApply:(criteria:Criteria)=>void; onCancel:()=>void;
}) {
  const [industry,setIndustry] = useState(applied.industry || suggested);
  const [region,setRegion] = useState(applied.region), [jd,setJd] = useState(applied.jd);
  const industryInput = useRef<HTMLInputElement>(null);
  useEffect(()=>{ if (editing) industryInput.current?.focus(); },[editing]);
  function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const entered = industry.trim();
    if (needsIndustry && !entered) { industryInput.current?.focus(); return; }
    onApply({industry:!applied.industry && entered===suggested ? "" : entered,region:region.trim(),jd:jd.trim()});
  }
  return <form className="tm-market-refine-form tm-peer-industry-form" aria-label="城市寻访条件" onSubmit={submit}>
    {needsIndustry && <p>请填写要找的同行企业生产什么产品，或属于哪个行业。</p>}
    <Field label="行业或产品" required={needsIndustry}>
      <input ref={industryInput} value={industry} maxLength={160} placeholder="例如，汽车铝合金压铸件" onChange={event=>setIndustry(event.target.value)}/>
    </Field>
    {needsIndustry && suggestions.length > 0 && <div className="tm-market-pills" role="group" aria-label="建议行业">
      {suggestions.map(value => <Button key={value} size="small" variant="secondary" onClick={()=>setIndustry(value)}>{value}</Button>)}
    </div>}
    <details className="tm-market-refine" open={Boolean(applied.jd || applied.region)}>
      <summary tabIndex={0}>岗位要求与寻访地区<ChevronDown size={14} aria-hidden="true"/></summary>
      <div className="tm-peer-extra-fields">
        <Field label="补充岗位要求"><textarea rows={2} value={jd} maxLength={3500} onChange={event=>setJd(event.target.value)}/></Field>
        <Field label="寻访地区"><input value={region} maxLength={80} placeholder="例如，长三角" onChange={event=>setRegion(event.target.value)}/></Field>
      </div>
    </details>
    <div className="tm-market-form-actions">
      {editing && !needsIndustry && <Button size="small" variant="quiet" onClick={onCancel}>取消</Button>}
      <Button type="submit" size="small" variant="primary" disabled={needsIndustry && !industry.trim()}>查找同行企业</Button>
    </div>
  </form>;
}

export function SourcingCityResearch({positionId,roleId,title,existingCompanies=[],onCompanyAdded,onClose}:Scope & {
  existingCompanies?:string[];onCompanyAdded?:()=>void;onClose:()=>void;
}) {
  const [applied,setApplied]=useState<Criteria>({industry:"",region:"",jd:""});
  const [jobId,setJobId]=useState(""),[editing,setEditing]=useState(false);
  const [added,setAdded]=useState<string[]>([]);
  const [adding,setAdding]=useState("");
  const [addError,setAddError]=useState("");
  const command=useCommandKey();
  const joined=new Set([...existingCompanies.map(companyKey), ...added]);
  const {report,previous,error,loading,retry,jobs}=useResearch({mode:"cities",title,positionId,roleId,jobId,...applied},true,0);
  const data=report || previous;
  const industry=data?.industry || applied.industry;
  const needsIndustry=Boolean(data?.needsIndustry);
  const showForm=editing || needsIndustry;
  const header=useRef<HTMLDivElement>(null);
  function closeForm() {
    setEditing(false);
    header.current?.focus({preventScroll:true});
  }
  function apply(criteria:Criteria) {
    closeForm();
    if (criteria.industry===applied.industry && criteria.region===applied.region && criteria.jd===applied.jd) retry();
    else setApplied(criteria);
  }
  async function addCompany(peer: MarketPeer) {
    const key = companyKey(peer.name);
    if (!positionId || !roleId || adding || joined.has(key)) return;
    setAdding(key); setAddError("");
    try {
      await mapFetch("/api/talent-map", command({ action:"start_sourcing", positionId, name:peer.name,
        targetTitle:title, reason:(peer.rationale || peer.business).slice(0,1500) }));
      setAdded(current => [...current, key]);
      onCompanyAdded?.();
    } catch (problem) { setAddError(message(problem)); }
    finally { setAdding(""); }
  }
  return <MapRecordDialog title="城市寻访建议" icon={<MapPin size={20} strokeWidth={1.8}/>}
    context={<strong>{title}</strong>} className="tm-record-dialog--research" closeDisabled={Boolean(adding)} onClose={onClose}>
    <section className="tm-market-cities" aria-label="同行企业分布">
      {jobs && jobs.length>1 && <div className="tm-market-job">
        <span>招聘 JD</span><ChoiceSelect aria-label="选择招聘 JD" placeholder="选择本次寻访的招聘 JD" value={jobId || report?.jobId || ""}
          options={jobs.map(job=>({value:job.id,label:job.title,detail:job.department}))} onValueChange={setJobId}/>
      </div>}
      <div ref={header} tabIndex={-1} className="tm-peer-query">
        {showForm ? <CityConditions applied={applied} suggested={data?.industry || ""} suggestions={data?.suggestedIndustries || []} needsIndustry={needsIndustry}
          editing={editing} onApply={apply} onCancel={closeForm}/> : (!loading || industry) && <div className="tm-peer-scope">
          <div>{industry ? <><strong>{industry}</strong>{data?.industryBasis && <small>{data.industryBasis}</small>}</> : <strong>同行企业分布</strong>}
            {applied.region && <small>寻访地区 · {applied.region}</small>}</div>
          <Button size="small" onClick={()=>setEditing(true)}>调整查询条件</Button>
        </div>}
      </div>
      {loading && <p role="status" className="tm-market-progress">正在核实同行企业的主营业务和所在城市…</p>}
      {error && <div className="tm-market-feedback">
        <p role="alert">{error}</p><Button size="small" onClick={retry}>重试</Button>
      </div>}
      {data?.needsJob && <p>该岗位关联了多份招聘 JD，请选择本次寻访使用的 JD。</p>}
      {addError && <p role="alert">加入对标公司失败。{addError}</p>}
      {data && !needsIndustry && !data.needsJob && (report || data.cities.some(city=>city.companies?.length)) && <>
        {!!data.industryClusterInsights?.length && <CityInsights insights={data.industryClusterInsights}/>}
        <CityFindings report={data} joined={joined} busy={adding} onAdd={positionId && roleId ? addCompany : undefined}/>
        {report && !report.analysisAvailable && <Button className="tm-market-retry" size="small" onClick={retry}>重新检索</Button>}
      </>}
    </section>
  </MapRecordDialog>;
}
