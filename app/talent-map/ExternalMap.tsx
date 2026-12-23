"use client";

import { CardButton } from "../components/ui/CardButton";
import { useRef, useState, type ReactNode } from "react";
import { Building2, ChevronDown, ChevronRight, ClipboardList, MapPin, Network, Plus, UserRoundPlus, UsersRound } from "lucide-react";
import { offlineResultLabels } from "../../lib/recruitment/offlineResult";
import { Button } from "../components/ui/Button";
import { ChoiceSelect } from "../components/ui/ChoiceSelect";
import { DeleteRoleButton } from "./DeleteRoleButton";
import { CompanyContacts, CompanyContactDirectory } from "./CompanyContacts";
import { MapRecordDialog } from "./MapRecordDialog";
import { CompanyPeopleLookup, SourcingCityResearch } from "./MarketResearch";
import { ReferralContacts } from "./ReferralContacts";
import { ChannelTable, SourcingProgress } from "./SourcingProgress";
import { channelNames, channelOf, channelSummary, followup, stateNames, type ChannelId, type RecruitmentPipeline, type SourcingCompany as Company } from "./sourcingRoutes";
import { openRecord, selectMapItem, updateMapLocation, useMapDisclosure, useMapLocation } from "./atlasLocation";

function DisclosedList<T>({ items, branch, limit = 3, unit, render }: {
  items: T[]; branch: string; limit?: number; unit: string; render: (item: T) => ReactNode;
}) {
  const [expanded, toggle] = useMapDisclosure(branch);
  return <><ul className="atlas-tree">{(expanded ? items : items.slice(0, limit)).map(render)}</ul>
    {items.length > limit && <Button size="small" variant="quiet" type="button" className="atlas-more" aria-expanded={expanded} onClick={toggle}>
      <ChevronDown size={13} />{expanded ? "收起" : "其余 " + (items.length - limit) + " " + unit}
    </Button>}</>;
}

function CompanyRecords({ company, roleId, filtered, onAddTitle,readOnly }: { company: Company; roleId: string; filtered: boolean; onAddTitle?:()=>void;readOnly?:boolean }) {
  const [expanded,togglePeople]=useMapDisclosure("people-"+company.id);
  const showPeople=filtered || expanded;
  return <li className="atlas-tree-item">
    <CardButton type="button" className="atlas-node atlas-company" onClick={() => openRecord("external", roleId, { companyId: company.id })}>
      <i className="atlas-node-icon" aria-hidden="true"><Building2 size={16} /></i>
      <span className="atlas-node-name"><b>{company.name}</b><small>{company.targetTitle}</small>{company.reason && <small>{company.reason}</small>}</span>
      <ChevronRight size={14} />
    </CardButton>
    <div className="tm-company-row-actions">
      {!readOnly && <CompanyPeopleLookup company={company.name} title={company.targetTitle} roleId={roleId}/>}
      {!filtered && company.leads.length>0 && <Button size="small" variant="quiet" aria-expanded={showPeople}
        aria-label={(showPeople?"收起":"展开")+company.name+"的寻访人选"} onClick={togglePeople}>{company.leads.length} 名人选 <ChevronDown size={13}/></Button>}
      <CompanyContacts companyId={company.id} roleId={roleId} companyName={company.name}/>
      {onAddTitle && <Button size="small" icon={<Plus size={14}/>} aria-label={"为"+company.name+"添加寻访职务"} onClick={onAddTitle}>添加寻访职务</Button>}
    </div>
    {showPeople && company.leads.length > 0 && <div className="atlas-leaves">
      <DisclosedList items={company.leads} branch={"company-" + company.id} limit={2} unit="人" render={lead => (
        <li key={lead.id} className="atlas-tree-item">
          <CardButton type="button" className="atlas-leaf" onClick={() => openRecord("external", roleId, { companyId: company.id, leadId: lead.id })}>
            <span className="atlas-stop" aria-hidden="true" /><span><b>{lead.name}</b><small>{stateNames[lead.state]}</small>
              {lead.source && <small className="atlas-lead-source">{lead.source}</small>}
              <small>{[lead.ownerName || lead.owner, lead.nextOn ? "下次联系 " + lead.nextOn : lead.reviewOn ? "资料复核 " + lead.reviewOn : ""].filter(Boolean).join(" · ")}</small>
            </span>
          </CardButton>
        </li>
      )} />
    </div>}
  </li>;
}

const pipelineStages: Record<string, string> = {
  new: "简历筛选中", screening: "简历筛选中", interview: "面试中", interview_passed: offlineResultLabels.interview_passed,
  offer: offlineResultLabels.offer, accepted: "已录用 / 待入职",
};

function ChannelPipeline({ candidates }: { candidates: RecruitmentPipeline[number]["candidates"] }) {
  return <section aria-label="关联招聘岗位的在流程候选人" className="tm-channel-pipeline">
    <h3>招聘在流程 · {candidates.length} 人</h3>
    <ul className="tm-source-detail-list">{candidates.map(candidate => <li key={candidate.applicationId}>
      <strong>{candidate.name}</strong>{candidate.title && <span> · {candidate.title}</span>}
      <p>{pipelineStages[candidate.stage]}{candidate.source && " · " + candidate.source}</p>
    </li>)}</ul>
  </section>;
}

function ContactTarget({companies,chooseCompany,referral,registerReferral,addCompany,onClose}:{
  companies:Company[];chooseCompany:(id:string)=>void;referral:()=>void;registerReferral?:()=>void;addCompany?:()=>void;onClose:()=>void;
}) {
  const [search,setSearch]=useState("");
  const matches=companies.filter(c=>(c.name+" "+c.targetTitle).toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()));
  return <MapRecordDialog title="登记联系人" className="tc-contact-dialog" onClose={onClose}
    secondary={<Button variant="secondary" onClick={onClose}>取消</Button>}><div className="tm-contact-target">
    <section><h3>对标公司联系人</h3>
    {companies.length>4 && <input aria-label="查找对标公司" type="search" placeholder="公司或对应职务" value={search} onChange={e=>setSearch(e.target.value)}/>}
    {companies.length>0 ? <ul>{matches.map(c=><li key={c.id}><CardButton onClick={()=>chooseCompany(c.id)} type="button"><span><strong>{c.name}</strong><small>{c.targetTitle}</small></span><ChevronRight size={15}/></CardButton></li>)}</ul>
      : <><p>暂无对标公司。</p>{addCompany && <Button onClick={addCompany}>新建公司并登记联系人</Button>}</>}
    {companies.length>0 && !matches.length && <p>没有匹配的对标公司。</p>}</section>
    <section><h3>同行引荐</h3><div className="tm-contact-choice-actions"><Button onClick={referral}>登记同行引荐联系人</Button>
      {registerReferral && <Button variant="quiet" onClick={registerReferral}>登记推荐人选</Button>}</div></section>
  </div></MapRecordDialog>;
}

export function ExternalMap({positionId,roleId,roleVersion,title,org,owner,companies,toolbar,onAddCompany,sourcingJobId,readOnly=false,onRoleDeleted,
  recruitmentPipeline,pipelineError,onRetryPipeline,onCompaniesChanged}:{
  positionId:string;roleId?:string;title:string;org:string;owner?:string;sourcingJobId?:string;
  roleVersion?:number;onRoleDeleted?:()=>void;
  recruitmentPipeline?:RecruitmentPipeline;pipelineError?:string;onRetryPipeline?:()=>void;onCompaniesChanged?:()=>void;
  companies?:Company[];toolbar?:ReactNode;onAddCompany?:(existingCompany?:string,withContact?:boolean)=>void;readOnly?:boolean;
}) {
  const query=useMapLocation();
  const rawRoute=query.get("channel") || "";
  const route=rawRoute==="companies" ? "" : rawRoute;
  const state=query.get("leadState") || "";
  const detail=query.get("sourceDetail") || "";
  const all=companies || [];
  const allPeople=all.flatMap(c=>c.leads);
  const displayOwner=allPeople.find(p=>p.owner===owner && p.ownerName)?.ownerName || owner;
  const allChannels=channelSummary(all,"");
  const channels=channelSummary(all,state).filter(c=>!route || c.key===route);
  const filtered=Boolean(route || state);
  const visible=filtered ? all.flatMap(c=>{
    const leads=c.leads.filter(l=>(!route || channelOf(l.source)===route) && (!state || l.state===state));
    return leads.length?[{...c,leads}]:[];
  }):all;
  const targetLeads=visible.flatMap(company=>company.leads);
  const companyProgress=targetLeads.length ? Math.round(100 * targetLeads.filter(person=>person.state === "converted").length / targetLeads.length) : 0;
  const selectedCompany=all.find(c=>c.id===query.get("benchmark")) || all[0];
  const activeChannel=channels.find(c=>c.key===detail);
  const allowContacts=!readOnly && Boolean(roleId || onAddCompany);
  const allowRegistration=!readOnly && Boolean(roleId && all.length);
  const [contactTarget,setContactTarget]=useState<"choose"|"referral"|{id:string}|null>(null);
  const [creatingReferral,setCreatingReferral]=useState(false);
  const contactTrigger=useRef<HTMLButtonElement>(null);
  function closeContact(){
    setContactTarget(null);
    window.requestAnimationFrame(()=>contactTrigger.current?.focus({preventScroll:true}));
  }
  const contactCompany=typeof contactTarget==="object" && contactTarget ? all.find(c=>c.id===contactTarget.id) : undefined;
  function register(source?:string) {
    if(!allowRegistration || !roleId)return;
    openRecord("external",roleId,{entry:"lead",companyId:selectedCompany?.id,source});
  }
  const open=(key:string)=>selectMapItem("sourceDetail",key);
  const reset=()=>updateMapLocation({channel:"",leadState:"",sourceDetail:""},true);
  const availableStates=Object.entries(stateNames).filter(([key])=>key===state || allPeople.some(l=>l.state===key));
  const channelOptions=[{value:"",label:"全部渠道"},...(Object.keys(channelNames) as ChannelId[]).filter(key=>
    key!=="other" || allChannels.some(c=>c.key===key) || recruitmentPipeline?.some(c=>c.channel===key && c.count) || key===route)
    .map(key=>({value:key,label:channelNames[key],detail:(allChannels.find(c=>c.key===key)?.people.length || 0)+" 人"}))];
  const channelDetail=Object.hasOwn(channelNames,detail) ? channelNames[detail as ChannelId] : undefined;
  const channelId=channelDetail ? detail as ChannelId : undefined;
  const candidates=recruitmentPipeline?.find(item=>item.channel===channelId)?.candidates ?? [];
  const channelAction = readOnly || !channelId ? null : channelId==="pool" ?
    <a className="tc-download" href="/recruitment?view=talents">打开招聘人才库</a> : channelId==="platform" ?
    <a className="tc-download" href="/recruitment?view=inbox">打开招聘收件箱</a> : channelId==="referral" && allowContacts ?
    <Button onClick={()=>setCreatingReferral(true)}>登记同行引荐联系人</Button> : null;
  const channelRegistration=allowRegistration && channelId && channelId!=="pool" &&
    <Button onClick={()=>register(channelId==="other" ? undefined : channelDetail)}>登记本渠道人选</Button>;
  return <section className="tm-sourcing-workbench" data-testid="talent-atlas" aria-label="岗位寻访路线">
    <header className="tm-source-page-head"><div><h2>外部寻访地图 <span>· {title}</span></h2>
      <p>{org}{displayOwner && " · 岗位负责人 "+displayOwner}{sourcingJobId && <> · <a href={"/recruitment?view=jobs&jobId="+encodeURIComponent(sourcingJobId)}>查看招聘岗位</a></>}</p></div><div className="tc-workflow-actions">
      {roleId && <Button size="small" variant="secondary" icon={<ClipboardList size={15}/>} onClick={()=>openRecord("external",roleId)}>岗位寻访记录</Button>}
      {onRoleDeleted && roleId && roleVersion !== undefined && roleVersion > 0 &&
        <DeleteRoleButton roleId={roleId} roleTitle={title} version={roleVersion} onDeleted={onRoleDeleted}/>}
    </div></header>
    <div className="tm-source-commandbar" role="toolbar" aria-label="寻访筛选与操作">
      <div className="tm-source-tool-group" role="group" aria-label="筛选条件">
        <div className="tm-source-tool-fields">
          <div><span>岗位</span>{toolbar || <strong className="tm-source-position">{title}</strong>}</div>
          <div><span>寻访渠道</span><ChoiceSelect compact aria-label="寻访渠道" placeholder="全部渠道" value={route} options={channelOptions}
            onValueChange={value=>updateMapLocation({channel:value,sourceDetail:"",open:""})}/></div>
          {(availableStates.length>1 || state) && <div><span>人选进展</span><ChoiceSelect compact aria-label="人选进展" placeholder="全部进展" value={state}
            options={[{value:"",label:"全部进展"},...availableStates.map(([value,label])=>({value,label}))]} onValueChange={value=>updateMapLocation({leadState:value,sourceDetail:"",open:""})}/></div>}
          {filtered && <Button size="small" variant="quiet" onClick={reset}>清除渠道筛选</Button>}
        </div>
      </div>
      <div className="tm-source-tool-group" role="group" aria-label="常用操作">
        <div className="tm-source-commands">
          {!readOnly && (roleId || onAddCompany) && <Button variant="secondary" icon={<MapPin size={15}/>} disabled={!companies} onClick={()=>open("cities")}>城市寻访建议</Button>}
          {allowContacts && <Button variant="secondary" ref={contactTrigger} icon={<UsersRound size={15}/>} onClick={()=>setContactTarget("choose")}>登记联系人</Button>}
          {allowRegistration && <Button variant="secondary" icon={<UserRoundPlus size={15}/>} onClick={()=>register(route && route!=="other" ? channelNames[route as ChannelId] : undefined)}>登记人选</Button>}
          {onAddCompany && <Button variant="primary" icon={<Plus size={15}/>} onClick={()=>onAddCompany()}>添加对标公司</Button>}
        </div>
      </div>
    </div>
    {companies ? <SourcingProgress channels={channels} pipeline={recruitmentPipeline} title={title} org={org} route={route} roleId={roleId}
      companyCount={new Set(visible.map(c=>c.name.normalize("NFKC").toLocaleLowerCase())).size} selected={detail || route}
      companyTargets={visible.length} companyProgress={companyProgress} open={open} openRole={()=>openRecord("external",roleId)}/> : <p role="status">正在读取岗位寻访记录…</p>}
    {pipelineError && <p role="alert">招聘在流程数据读取失败。{pipelineError} <Button size="small" onClick={onRetryPipeline}>重新读取招聘进展</Button></p>}
    {channels.length ? <ChannelTable channels={channels} open={open}/> : companies && <section className="tm-source-start" aria-label="当前寻访进展">
          {filtered ? <><Network size={24} aria-hidden="true"/><h3>当前筛选下没有登记人选</h3></>
            : <>
              <ClipboardList size={24} aria-hidden="true"/><h3>{all.length?"尚未登记寻访人选":"尚未添加对标公司"}</h3>
            </>}
        </section>}
    {roleId && visible.length>0 && <section className="tm-target-records" aria-label="对标公司与人选"><header><h3>对标公司与人选</h3><span>{visible.length} 个对标职务</span></header>
      <DisclosedList items={visible} unit="个目标" branch="companies" render={company=><CompanyRecords key={company.id} company={company} roleId={roleId} filtered={filtered} readOnly={readOnly}
        onAddTitle={onAddCompany && visible.find(item=>item.name===company.name)?.id===company.id ? ()=>onAddCompany(company.name) : undefined}/>}/>
    </section>}
    {detail==="companies" && <MapRecordDialog title="对标公司清单" onClose={()=>open("")}>
      {!visible.length && <><p>当前范围尚未登记对标公司与职务。</p>{onAddCompany && <Button onClick={()=>onAddCompany()}>添加对标公司</Button>}</>}
      <ul className="tm-source-detail-list">{visible.map(c=><li key={c.id}>
      <CardButton type="button" onClick={()=>openRecord("external",roleId,{companyId:c.id})}>{c.name} · {c.targetTitle}<ChevronRight size={14}/></CardButton>{c.reason && <p>{c.reason}</p>}</li>)}</ul></MapRecordDialog>}
    {!readOnly && companies && detail==="cities" && <SourcingCityResearch positionId={positionId} roleId={roleId} title={title}
      existingCompanies={all.map(company => company.name)} onCompanyAdded={onCompaniesChanged} onClose={()=>open("")}/>}
    {channelDetail && <MapRecordDialog title={channelDetail+" · 寻访人选"} onClose={()=>{setCreatingReferral(false);open("");}}>
      {!!candidates.length && <ChannelPipeline candidates={candidates}/>}
      <h3>寻访登记人选</h3>
      {activeChannel ? <ul className="tm-source-detail-list">{activeChannel.people.map(p=><li key={p.id}><CardButton type="button" onClick={()=>openRecord("external",roleId,{companyId:p.company.id,leadId:p.id})}>
        {p.name} · {p.title}<ChevronRight size={14}/></CardButton><p>{p.company.name} · {p.company.targetTitle}</p>
        <small>{stateNames[p.state]} · {p.ownerName || p.owner || "经办人待指定"}</small><p>{followup(p)}</p></li>)}</ul> :
        <p>当前筛选范围内还没有来自{channelDetail}的登记人选。</p>}
      {channelId === "referral" && <section className="tm-referral-directory" aria-label="同行引荐联系人">
        <h3>同行引荐联系人</h3>
        <ReferralContacts positionId={positionId} roleTitle={title} readOnly={readOnly} creating={creatingReferral} onCloseCreate={()=>setCreatingReferral(false)}/>
      </section>}
      <div className="tm-contact-choice-actions">{channelAction}{channelRegistration}</div>
    </MapRecordDialog>}
    {contactTarget==="choose" && <ContactTarget companies={all} chooseCompany={id=>setContactTarget({id})} referral={()=>{setCreatingReferral(true);setContactTarget("referral");}}
      registerReferral={allowRegistration ? ()=>{setContactTarget(null);register("同行转介绍");}:undefined}
      addCompany={onAddCompany ? ()=>{setContactTarget(null);onAddCompany(undefined,true);}:undefined} onClose={closeContact}/>}
    {contactCompany && roleId && <CompanyContactDirectory key={contactCompany.id} companyId={contactCompany.id} roleId={roleId} companyName={contactCompany.name} startNew onClose={closeContact}/>}
    {contactTarget==="referral" && <MapRecordDialog title="同行引荐联系人" context={title} onClose={()=>{setCreatingReferral(false);closeContact();}}
      primary={<Button variant="primary" onClick={()=>setCreatingReferral(true)}>登记同行引荐联系人</Button>}>
      <ReferralContacts positionId={positionId} roleTitle={title} creating={creatingReferral} onCloseCreate={()=>setCreatingReferral(false)}/>
    </MapRecordDialog>}
  </section>;
}
