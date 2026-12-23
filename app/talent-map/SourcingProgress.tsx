"use client";
import { Button } from "../components/ui/Button";
import { OdometerNumber } from "../components/ui/motion/primitives";
import {ArrowRight,BookUser,Building2,ContactRound,Globe2,MessagesSquare,Network,Share2} from "lucide-react";
import {MapGraph,type MapNode} from "./MapGraph";
import {channelNames} from "./sourcingRoutes";
import type {RecruitmentPipeline,SourcingChannel} from "./sourcingRoutes";

const appearance = {
  pool:{icon:BookUser,tone:"success"},platform:{icon:Globe2,tone:"info"},referral:{icon:MessagesSquare,tone:"brand"},
  community:{icon:Network,tone:"purple"},alumni:{icon:ContactRound,tone:"warning"},other:{icon:Share2,tone:"neutral"},
  companies:{icon:Building2,tone:"warning"},
} as const;
export function SourcingProgress({channels,pipeline,title,org,roleId,companyCount,companyTargets,companyProgress,route,selected,open,openRole}:{
  channels:SourcingChannel[];pipeline?:RecruitmentPipeline;title:string;org:string;roleId?:string;companyCount:number;companyTargets:number;
  companyProgress:number;route:string;selected:string;
  open:(key:string)=>void;openRole:()=>void;
}) {
  const order = ["pool","platform","referral","companies","community","alumni","other"] as const;
  const nodes:MapNode[] = [];
  for(const key of order) {
    const { icon: Icon, tone } = appearance[key];
    if(key==="companies") { nodes.push({ id:key, title:"对标公司", metric:String(companyCount), detail:"家企业 · "+companyTargets+" 个职务",
      label:"查看对标公司清单", icon:<Icon size={16}/>, tone, progress:companyProgress }); continue; }
    if(route && key!==route) continue;
    const channel=channels.find(item=>item.key===key);
    const inProgress = pipeline?.find(item => item.channel === key)?.count ?? 0;
    if (!channel && !inProgress && key==="other" && !route) continue;
    const total = channel?.people.length ?? 0;
    const converted = channel?.people.filter(person => person.state === "converted").length ?? 0;
    nodes.push({ id:key, title:channelNames[key], metric:String(total), detail:"人登记 · "+(channel?.contacted ?? 0)+" 人已联系",
      label:"查看"+channelNames[key]+"渠道明细", icon:<Icon size={16}/>, tone,
      badge:inProgress ? inProgress+" 人在招聘流程" : undefined, progress:total ? Math.round(100 * converted / total) : 0 });
  }
  return <section className="tm-route-figure" aria-label="岗位与寻访渠道关系图">
    <MapGraph title={title} label="寻访渠道" nodes={nodes} selected={selected} onSelect={open} onRole={roleId?openRole:undefined}
      hubDetail={<>{org && <small>{org}</small>}<span className="tc-graph-hub-stats">
        <span><b>{pipeline ? <OdometerNumber value={pipeline.reduce((sum, item) => sum + item.count, 0)} /> : "—"}</b>招聘在流程</span><span><b><OdometerNumber value={companyCount} /></b>对标公司</span>
      </span></>}/>
  </section>;
}

export function ChannelTable({channels,open}:{channels:SourcingChannel[];open:(key:string)=>void}) {
  return <section className="tm-channel-progress"><header><h3>渠道进展</h3><span>{channels.length} 个渠道</span></header>
    <table aria-label="各渠道寻访进展"><thead><tr>{["寻访渠道","已登记","已联系","有效沟通","下一步","经办人","操作"].map(label=><th key={label} scope="col">{label}</th>)}</tr></thead>
      <tbody>{channels.map(channel=>{
        const {tone,icon:Icon}=appearance[channel.key];
        return <tr key={channel.key} data-source-tone={tone}>
        <th scope="row"><span className="tm-channel-name"><span className="tm-route-icon"><Icon size={15} aria-hidden="true"/></span>{channel.name}</span></th>
        <td data-label="已登记">{channel.people.length}</td><td data-label="已联系">{channel.contacted}</td><td data-label="有效沟通">{channel.engaged}</td>
        <td data-label="下一步">{channel.next}</td><td data-label="经办人" title={channel.owners.join("、")}>{channel.owners.slice(0,2).join("、")||"待指定"}{channel.owners.length>2 && " 等 "+channel.owners.length+" 人"}</td>
        <td><Button size="small" variant="quiet" type="button" className="tm-source-drill" aria-label={"查看"+channel.name+"人选"} onClick={()=>open(channel.key)}>查看<ArrowRight size={13}/></Button></td>
      </tr>;})}</tbody></table>
  </section>;
}
