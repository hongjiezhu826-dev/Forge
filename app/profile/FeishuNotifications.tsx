"use client";
import { useCallback,useEffect,useRef,useState } from "react";
import { Link2 } from "lucide-react";
import { fetchForgeJson } from "../ai/forgeApiClient";
import { SectionHeader } from "../components/ui/SectionHeader";
import { Button } from "../components/ui/Button";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { DialogPresence } from "../components/ui/Dialog";
import { ActionBar } from "../components/ui/ActionBar";
import { Disclosure } from "../components/ui/Disclosure";
import { FeishuWorkStatus } from './FeishuWorkStatus';
import { FeishuTaskSync } from './FeishuTaskSync';
import type { FeishuIntegrationStatus } from '../../lib/feishu/workStatus';
type Status={configured:boolean;callbackUrl:string;binding:{name:string;enabled:boolean;needsRebind:boolean}|null;deliveries:{id:string;sourceType:string;status:string;errorCode:string;createdAt:string;updatedAt:string;cardState?:string;cardError?:string;cardCheckedAt?:string;canRetryCard?:boolean}[];sync?:{pending:number;failed:number;recentSuccess:number;lastSuccessAt:string|null};integration?:FeishuIntegrationStatus};
const states:Record<string,string>={pending:"等待发送",sending:"发送中",sent:"已送达",skipped:"已取消",failed:"发送失败"};
const kinds:Record<string,string>={task:"待办",notification:"项目通知",message:"站内消息"};
function failureMessage(code:string){
 if(code==="DELIVERY_UNKNOWN"||code==="RETRY_WINDOW_EXPIRED")return "送达结果尚未确认，请到飞书核对；本站不会重新发送这条提醒。";
 if(code==="NETWORK"||code==="TRANSIENT_FAILURE"||/^HTTP_5/.test(code))return "飞书接口暂时不可用，请稍后刷新状态。";
 if(code==="HTTP_429"||code==="API_99991400"||code==="API_230020")return "飞书接口请求受限，系统会按重试间隔处理。";
 if(code==="BINDING_CHANGED")return "绑定状态已变更，这条提醒已取消。";
 if(code==="COALESCED")return "已合并到同批提醒。";
 if(code==="WAITING_FOR_EDIT_SETTLE")return "任务仍在编辑，待内容稳定后发送。";
 if(code==="ALREADY_REMINDED")return "近期已发送同类提醒。";
 if(code==="NO_LONGER_ELIGIBLE"||code==="TASK_REASSIGNED")return "任务或访问范围已变更，已停止发送。";
 return "飞书接口未完成请求，请管理员检查应用权限、可用范围和原消息状态。";
}
export function FeishuNotifications({isAdmin=false}:{isAdmin?:boolean}){
 const [data,setData]=useState<Status|null>(null),[error,setError]=useState(""),[busy,setBusy]=useState(false),[notice,setNotice]=useState("");
 const [confirmDisconnect,setConfirmDisconnect]=useState<{name:string}|null>(null);
 const inFlight=useRef(false);
 const load=useCallback(async()=>{if(inFlight.current)return;inFlight.current=true;setBusy(true);try{const result=await fetchForgeJson<Status&{error?:string}>("/api/integrations/feishu");if(!result.response.ok)throw new Error(result.data.error||"暂时无法读取连接状态。");setData(result.data);setError("");}catch(e){setError(e instanceof Error?e.message:"读取失败。");}finally{inFlight.current=false;setBusy(false);}},[]);
 useEffect(()=>{void Promise.resolve().then(load).then(()=>{const outcome=new URLSearchParams(window.location.search).get("feishu");if(outcome){setNotice(outcome==="connected"?"飞书已绑定，开始接收新增提醒。":outcome==="wrong-company"?"请使用本公司飞书账号重新绑定。":outcome==="already-bound"?"此飞书账号已绑定其他本站账号。":"绑定未完成，请重新发起授权。");const url=new URL(window.location.href);url.searchParams.delete("feishu");window.history.replaceState(null,"",url.pathname+url.search+url.hash);}});},[load]);
 async function act(action:string,id?:string){
  if(inFlight.current)return false;
  inFlight.current=true;setBusy(true);setError("");setNotice("");
  try{
   const result=await fetchForgeJson<Status&{url?:string;error?:string}>("/api/integrations/feishu",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action,...(id?{id}:{})})});
   if(!result.response.ok)throw new Error(result.data.error||"操作失败。");
   if(action==="connect"&&result.data.url){
    const url=new URL(result.data.url);
    if(url.origin!=="https://accounts.feishu.cn")throw new Error("授权地址无效。");
    window.location.assign(url.toString());
   }else{
    setData(result.data);
    setNotice(action==="retry-result"?"已安排结果投递，业务结果保持不变。":action==="retry-card"?"已安排原卡片更新，等待后台处理。":action==="pause"?"已暂停新提醒；已交给飞书的消息可能仍会到达。":action==="disconnect"?"已解除绑定，停止后续推送。":"已恢复新增提醒，暂停期间的消息不补发。");
   }
   return true;
  }catch(error){
   setError(error instanceof Error?error.message:"操作失败。");
   return false;
  }finally{inFlight.current=false;setBusy(false);}
 }
 async function disconnect(){
  if(await act("disconnect"))setConfirmDisconnect(null);
 }
 return <section className="profile-panel feishu-panel" id="feishu-connection" tabIndex={-1}>
  <SectionHeader index="04" title={<span className="profile-section-title"><Link2 size={24} aria-hidden="true"/>飞书提醒</span>}/>
  <div className="feishu-content">
   {error&&!confirmDisconnect&&<p role="alert" className="feishu-error">{error} <Button size="small" disabled={busy} onClick={()=>void load()}>重新读取</Button></p>}
   {notice&&<p role="status">{notice}</p>}
   {!data&&!error&&<p role="status">正在读取连接状态…</p>}
   {data&&<>
    <ActionBar label="飞书连接操作" leading={
      <div className="feishu-connection"><strong>{data.binding?data.binding.name:"尚未绑定飞书"}</strong><span>{!data.configured?"等待管理员配置应用":data.binding?.needsRebind?"应用已变更，请重新绑定":data.binding?data.binding.enabled?"接收已开启":"接收已暂停":"应用已就绪"}</span></div>
    }>
     {!data.binding||data.binding.needsRebind?<Button icon={<Link2 size={17}/>} disabled={!data.configured||busy} onClick={()=>void act("connect")}>绑定飞书账号</Button>:<Button disabled={!data.configured||busy} onClick={()=>void act(data.binding!.enabled?"pause":"resume")}>{data.binding.enabled?"暂停接收":"恢复接收"}</Button>}
     {data.binding&&<Button variant="danger" disabled={busy} onClick={()=>{setError("");setConfirmDisconnect(data.binding);}}>解除绑定</Button>}
     <Button disabled={busy} onClick={()=>void load()} variant="quiet">刷新状态</Button>
    </ActionBar>
    {data.sync && <p className="feishu-summary" aria-label="我的飞书同步状态">
      {data.sync.pending > 0 && <span>等待处理 {data.sync.pending}</span>}
      {data.sync.failed > 0 && <span className="feishu-error">处理失败 {data.sync.failed}</span>}
      {data.sync.recentSuccess > 0 && <span>近 14 天送达 {data.sync.recentSuccess} 条</span>}
      {data.sync.lastSuccessAt && <span>最近送达 <time dateTime={data.sync.lastSuccessAt}>
        {new Date(data.sync.lastSuccessAt).toLocaleString("zh-CN",{hour12:false,year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit"})}
      </time></span>}
    </p>}
    {data.integration&&<FeishuWorkStatus data={data.integration} busy={busy} onRecover={id=>void act('retry-result',id)}/>}
    {data.binding?.enabled&&!data.binding.needsRebind&&<FeishuTaskSync isAdmin={isAdmin}/>}
    {data.deliveries.length>0&&<Disclosure className="feishu-history" label={`最近发送记录（${data.deliveries.length}）`}><ul>{data.deliveries.map((item,index)=><li key={item.id??index}><span>{kinds[item.sourceType]??"通知"}</span><span>{states[item.status]??"状态待确认"}</span><time dateTime={item.createdAt}>{new Date(item.createdAt).toLocaleString("zh-CN",{hour12:false})}</time>{item.errorCode&&<small>{failureMessage(item.errorCode)}</small>}{item.cardState&&item.cardState!=="none"&&<small>{item.cardState==="failed"?`原卡片更新失败：${failureMessage(item.cardError??"")}`:item.cardState==="pending"?"原卡片等待同步":"原卡片已同步"}{item.canRetryCard&&<> <Button size="small" disabled={busy} onClick={()=>void act("retry-card",item.id)}>重试卡片更新</Button></>}</small>}</li>)}</ul></Disclosure>}
   </>}
   <DialogPresence>{confirmDisconnect&&<ConfirmDialog open busy={busy} error={error} title="解除当前账号的飞书绑定？" confirmLabel="确认解除绑定"
    description={`解除后，当前 Forge 账号将无法使用“${confirmDisconnect.name}”的飞书身份扫码登录，也将停止接收后续飞书提醒。请先确认能用 Forge 用户名和密码登录。`}
    onCancel={()=>{setError("");setConfirmDisconnect(null);}}
    onConfirm={()=>void disconnect()}/>}</DialogPresence>
  </div>
 </section>;
}
