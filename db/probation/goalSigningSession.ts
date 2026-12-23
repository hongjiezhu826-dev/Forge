import { getRuntimeEnv } from "../../app/runtimeEnv";
import { resolveAccountGroupContext } from "../../app/auth/accountGroupContext";
import { expectedHttpError } from "../../lib/server/httpErrors";
import { feishuConfig,type FeishuConfig,type FeishuIdentity } from "../../lib/server/feishuClient";
import { probationGoalRecipientProof } from "./goalDelivery";

export const goalSigningCookie="forge_probation_signing";
export const goalSigningSeconds=10*60;
const encoder=new TextEncoder();
type Evidence={user_id:string;username:string;source_id:string;binding_id:string;web_open_id:string;hr_open_id:string;union_id:string;tenant_key:string};
type Ticket={caseId:string;version:number;group:string;subject:string;address:string;nonce:string;expires:number};
export const signingPath=(id:string)=>"/probation/"+encodeURIComponent(id)+"/sign";
const hex=(data:ArrayBuffer)=>Array.from(new Uint8Array(data),byte=>byte.toString(16).padStart(2,"0")).join("");
function base64(bytes:Uint8Array) { return btoa(String.fromCharCode(...bytes)).replaceAll("+","-").replaceAll("/","_").replace(/=+$/,""); }
async function key() {
  const secret=getRuntimeEnv("FORGE_AUTH_SESSION_SECRET")?.trim();
  if (!secret || secret.length<32) throw expectedHttpError("access_denied");
  return crypto.subtle.importKey("raw",encoder.encode("forge/employee-goal/v1/"+secret),{name:"HMAC",hash:"SHA-256"},false,["sign","verify"]);
}
const signedAddress=async(row:Evidence)=>hex(await crypto.subtle.digest("SHA-256",encoder.encode(JSON.stringify([
  row.user_id,row.source_id,row.binding_id,row.tenant_key,row.union_id,row.web_open_id,row.hr_open_id]))));
async function evidence(db:D1Database,app:FeishuConfig|null,group:string,caseId:string,version:number) {
  if(!app || app.groupId!==group) return null;
  const query=probationGoalRecipientProof(group,caseId,version,app);
  const row=await db.prepare(query.sql).bind(...query.bindings).first<Evidence>();
  return row?{query,row}:null;
}
/** Only provider-exchanged OAuth credentials and a consumed, browser-bound return path reach this function. */
export async function beginGoalSigning(db:D1Database,config:FeishuConfig,identity:FeishuIdentity,target:string) {
  const url=new URL(target,config.origin);
  const match=/^\/probation\/([A-Za-z0-9_-]{1,128})$/.exec(url.pathname);
  const number=url.searchParams.get("version");
  if(url.origin!==config.origin || !match || url.searchParams.get("tab")!=="goals" || !number || !/^[1-9]\d{0,7}$/.test(number)) return null;
  const caseId=match[1],version=Number(number);
  const receipt=await evidence(db,config,config.groupId,caseId,version);
  if(!receipt) {
    // Older personal-signature links can still use their originally bound Forge login.
    const protectedVersion=await db.prepare(`SELECT 1 FROM probation_cases c JOIN json_each(c.record_json,'$.versions') v
      WHERE c.account_group_id=? AND c.id=? AND json_extract(v.value,'$.number')=? AND json_type(v.value,'$.feishuRecipient')='object'`)
      .bind(config.groupId,caseId,version).first();
    if(protectedVersion) throw expectedHttpError("access_denied");
    return null;
  }
  const row=receipt.row;
  if(identity.tenantKey!==config.tenantKey || identity.tenantKey!==row.tenant_key || identity.openId!==row.web_open_id ||
    !identity.unionId || identity.unionId!==row.union_id) throw expectedHttpError("access_denied");
  const ticket:Ticket={group:config.groupId,caseId,version,subject:row.user_id,address:await signedAddress(row),nonce:crypto.randomUUID(),expires:Date.now()+goalSigningSeconds*1000};
  const payload=base64(encoder.encode(JSON.stringify(ticket)));
  return {path:signingPath(caseId),target:signingPath(caseId)+"?version="+version,
    token:payload+"."+hex(await crypto.subtle.sign("HMAC",await key(),encoder.encode(payload)))};
}

export async function authorizeGoalSigning(db:D1Database,token:string,caseId:string,version:number) {
  if(token.length>2300 || !/^[\w-]+\.[a-f0-9]{64}$/.test(token)) throw expectedHttpError("access_denied");
  const [encoded,signature]=token.split(".");
  const signatureBytes=Uint8Array.from(signature.match(/../g)!,v=>parseInt(v,16));
  if(!await crypto.subtle.verify("HMAC",await key(),signatureBytes,encoder.encode(encoded))) throw expectedHttpError("access_denied");
  const ticket:Ticket=JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(encoded.replaceAll("-","+").replaceAll("_","/")),v=>v.charCodeAt(0))));
  if(ticket.caseId!==caseId || ticket.version!==version || ticket.expires<=Date.now()) throw expectedHttpError("access_denied");
  const live=await evidence(db,feishuConfig(),ticket.group,caseId,version);
  if(!live || live.row.user_id!==ticket.subject || await signedAddress(live.row)!==ticket.address) throw expectedHttpError("access_denied");
  const scope=await resolveAccountGroupContext(db,{userId:live.row.user_id,username:live.row.username},ticket.group);
  if(!scope || scope.platformRole!=="standard" || ["visitor","owner","hrvp","site_admin"].includes(scope.effectiveRole))
    throw expectedHttpError("access_denied");
  return {scope,ticket,guard:{sql:`EXISTS(SELECT 1 FROM (${live.query.sql}) proof WHERE user_id=? AND source_id=?
    AND binding_id=? AND tenant_key=? AND union_id=? AND web_open_id=? AND hr_open_id=?)`,
    bindings:[...live.query.bindings,live.row.user_id,live.row.source_id,live.row.binding_id,live.row.tenant_key,live.row.union_id,live.row.web_open_id,live.row.hr_open_id]}};
}
