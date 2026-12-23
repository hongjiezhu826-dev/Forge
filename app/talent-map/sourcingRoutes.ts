import type { RoleNetwork } from "../../db/talentMap/relationship";
import type { sourceWorkspace } from "../../db/talentMap/sourcing";
import { channelNames, channelOf, type ChannelId } from "../../lib/talent/sourcingChannels";
export { channelNames, channelOf, type ChannelId };

export type SourcingCompany = NonNullable<RoleNetwork["external"]>["companies"][number];
export type RecruitmentPipeline = Awaited<ReturnType<typeof sourceWorkspace>>["recruitmentPipeline"];
export type SourcingLead = SourcingCompany["leads"][number];
export type ChannelPerson = SourcingLead & { company: SourcingCompany };
export const stateNames: Record<SourcingLead["state"],string> = {
  new:"线索", contacted:"已联系", engaged:"有效沟通", converted:"已转招聘", stopped:"已停联",
};

export function followup(person:ChannelPerson) {
  if(person.state==="stopped")return "已停联";
  if(person.state==="converted")return "已转招聘";
  const dates=[{date:person.nextOn,text:"跟进"},{date:person.reviewOn,text:"复核资料"}]
    .filter(item=>item.date).sort((a,b)=>a.date.localeCompare(b.date));
  return dates.length ? dates[0].date+" "+dates[0].text+" · "+person.name :
    (person.contacted ? "补充下次跟进安排" : "核实联系信息")+" · "+person.name;
}
export function channelSummary(companies:SourcingCompany[], stage:string) {
  const groups = new Map<ChannelId,ChannelPerson[]>();
  for(const company of companies)for(const lead of company.leads) {
    if(stage && lead.state!==stage)continue;
    const key=channelOf(lead.source);
    const people=groups.get(key) || [];
    people.push({...lead,company});
    groups.set(key,people);
  }
  return (Object.keys(channelNames) as ChannelId[]).flatMap(key=>{
    const people=groups.get(key);
    if(!people?.length)return [];
    const active=people.filter(p=>p.state!=="converted" && p.state!=="stopped");
    const date=(p:ChannelPerson)=>[p.nextOn,p.reviewOn].filter(Boolean).sort()[0] || "9999";
    const next=[...active].sort((a,b)=>date(a).localeCompare(date(b)) || a.name.localeCompare(b.name,"zh-CN"))[0];
    const owners=[...new Set(people.map(p=>p.ownerName || p.owner).filter(Boolean))];
    return [{key,name:channelNames[key],people,contacted:people.filter(p=>p.contacted).length,engaged:people.filter(p=>p.engaged).length,
      next:next?followup(next):people.some(p=>p.state==="converted")?"到招聘记录查看进展":"本渠道线索已停联",owners}];
  });
}
export type SourcingChannel = ReturnType<typeof channelSummary>[number];
