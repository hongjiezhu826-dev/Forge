import type { TenantScope } from "../accountGroupTypes";
import { tenantTransactionCheck } from "../tenantTransactions";
import { expectedHttpError } from "../../lib/server/httpErrors";
import { text, version, type Data } from "./commands";

type Kind = "company" | "lead" | "company_contact" | "referral_contact" | "followup";
type Event = "remove" | "restore" | "recorded" | "withdraw";

// The three SQL identifiers come only from the fixed callers in this module and the talent map queries.
export function removed(kind: Kind, alias: string, id = "id") {
  return `(coalesce((SELECT e.action FROM tm_sourcing_record_events e
    WHERE e.account_group_id=${alias}.account_group_id AND e.entity_type='${kind}' AND e.entity_id=${alias}.${id}
    ORDER BY e.entity_version DESC LIMIT 1),'')='remove')`;
}
export const activeLeadCompany = `NOT ${removed("company","l","company_id")}`;
export function recordEvent(db:D1Database,scope:TenantScope,kind:Kind,id:string,entityVersion:number,action:Event,
  now:string,reason="",previousOwner="") {
  return db.prepare(`INSERT INTO tm_sourcing_record_events
    (account_group_id,entity_type,entity_id,entity_version,action,actor_username,reason,previous_owner,followup_id,created_at)
    VALUES(?,?,?,?,?,?,?,?,?,?)`).bind(scope.accountGroupId,kind,id,entityVersion,action,scope.actorUsername,reason,previousOwner,kind==="followup"?id:null,now);
}

export function changeContactVisibility(db:D1Database,scope:TenantScope,kind:"company_contact"|"referral_contact",parentId:string,
  input:Data,now:string) {
  const id=text(input.id), previous=version(input.version);
  const table=kind==="company_contact"?"tm_company_contacts":"tm_referral_contacts";
  const parent=kind==="company_contact"?"company_id":"org_position_id";
  const restore=input.action==="restore", hidden=removed(kind,table);
  const touch=db.prepare(`UPDATE ${table} SET version=version+1,updated_at=? WHERE account_group_id=? AND ${parent}=? AND id=? AND version=? AND ${hidden}=?`)
    .bind(now,scope.accountGroupId,parentId,id,previous,restore?1:0);
  return {entity:{id,version:previous+1},required:[0],statements:[touch,
    recordEvent(db,scope,kind,id,previous+1,restore?"restore":"remove",now)]};
}

export function changeCompanyVisibility(db:D1Database,scope:TenantScope,roleId:string,input:Data,now:string) {
  const id=text(input.companyId), previous=version(input.version), restore=input.action==="restoreCompany";
  const checks=restore?[]:[tenantTransactionCheck(db,`
    (SELECT count(*) FROM tm_leads l WHERE l.account_group_id=? AND l.company_id=? AND l.archived=0 AND
       (l.candidate_id='' OR EXISTS(SELECT 1 FROM recruitment_candidates c WHERE c.account_group_id=l.account_group_id AND c.id=l.candidate_id AND c.deleted_at='')))=?
    AND (SELECT count(*) FROM tm_company_contacts k WHERE k.account_group_id=? AND k.company_id=? AND NOT ${removed("company_contact","k")})=?`,
    scope.accountGroupId,id,version(input.leadCount),scope.accountGroupId,id,version(input.contactCount))];
  const touch=db.prepare(`UPDATE tm_companies SET version=version+1,updated_at=?
    WHERE account_group_id=? AND role_id=? AND id=? AND version=? AND ${removed("company","tm_companies")}=?`)
    .bind(now,scope.accountGroupId,roleId,id,previous,restore?1:0);
  return {entity:{id,version:previous+1},checks,required:[0],statements:[touch,
    recordEvent(db,scope,"company",id,previous+1,restore?"restore":"remove",now)]};
}

export function restoreLead(db:D1Database,scope:TenantScope,roleId:string,input:Data,now:string) {
  const id=text(input.leadId), previous=version(input.version);
  // A linked person may have opted out in a different map while this record was removed.
  const blocked=`EXISTS(SELECT 1 FROM tm_contact_blocks b WHERE b.account_group_id=l.account_group_id AND b.candidate_id=l.candidate_id)`;
  const statement=db.prepare(`UPDATE tm_leads AS l SET archived=0, version=version+1,updated_at=?,
    contact=CASE WHEN ${blocked} THEN 'stopped' ELSE contact END,
    next_on=CASE WHEN contact='stopped' OR ${blocked} THEN '' ELSE next_on END
    WHERE l.account_group_id=? AND l.role_id=? AND l.id=? AND l.version=? AND l.archived=1 AND l.name<>''
      AND ${activeLeadCompany} AND ${removed("lead","l")}
      AND (l.candidate_id='' OR EXISTS(SELECT 1 FROM recruitment_candidates c WHERE c.account_group_id=l.account_group_id AND c.id=l.candidate_id AND c.deleted_at=''))`)
    .bind(now,scope.accountGroupId,roleId,id,previous);
  return {entity:{id,version:previous+1},required:[0],statements:[statement,recordEvent(db,scope,"lead",id,previous+1,"restore",now)]};
}

type Followup = { id:string; outcome:string; owner:string; nextOn:string; previousOwner:string|null;
  createdAt:string; recordedVersion:number|null; withdrawnVersion:number|null };
type LeadState = { id:string; roleId:string; contact:string; owner:string; nextOn:string; version:number; updatedAt:string };
export async function withdrawFollowup(db:D1Database,scope:TenantScope,lead:LeadState,input:Data,now:string) {
  const id=text(input.followupId), reason=text(input.reason,500);
  const {results}=await db.prepare(`SELECT f.id,f.outcome,f.owner_username owner,f.next_on nextOn,f.created_at createdAt,
    e.previous_owner previousOwner,e.entity_version recordedVersion,w.entity_version withdrawnVersion
    FROM tm_followups f LEFT JOIN tm_sourcing_record_events e ON e.account_group_id=f.account_group_id
      AND e.entity_type='followup' AND e.entity_id=f.id AND e.action='recorded'
    LEFT JOIN tm_sourcing_record_events w ON w.account_group_id=f.account_group_id
      AND w.entity_type='followup' AND w.entity_id=f.id AND w.action='withdraw'
    WHERE f.account_group_id=? AND f.lead_id=? ORDER BY f.created_at,f.rowid`).bind(scope.accountGroupId,lead.id).all<Followup>();
  const target=results.find(row=>row.id===id);
  if(!target)throw expectedHttpError("resource_not_found");
  if(target.outcome==="stopped" || target.withdrawnVersion!==null)throw expectedHttpError("state_conflict");
  const ordinary=results.filter(row=>row.outcome!=="stopped");
  const active=ordinary.filter(row=>row.withdrawnVersion===null);
  const kept=active.filter(row=>row.id!==id), latest=kept.at(-1);
  const decision=kept.findLast(row=>row.outcome==="interested" || row.outcome==="declined");
  // An intervening preference update can clear a reminder. Withdrawing a note must never restart it.
  const last=active.at(-1);
  const knownSchedule=!!lead.nextOn || last?.createdAt===lead.updatedAt ||
    ordinary.some(row=>row.recordedVersion===lead.version || row.withdrawnVersion===lead.version);
  const canUseSchedule=lead.contact==="allowed" && knownSchedule && last?.nextOn===lead.nextOn;
  const nextOn=canUseSchedule?(latest?.nextOn??""):lead.nextOn;
  const owner=lead.contact==="stopped"?lead.owner:(latest?.owner??ordinary[0]?.previousOwner??lead.owner);
  const statement=db.prepare(`UPDATE tm_leads AS l SET contacted=?,interested=?,owner_username=?,next_on=?,version=version+1,updated_at=?
    WHERE l.account_group_id=? AND l.role_id=? AND l.id=? AND l.version=? AND l.archived=0 AND ${activeLeadCompany}`)
    .bind(kept.length?1:0,decision?.outcome==="interested"?1:0,owner,lead.contact==="allowed"?nextOn:"",now,scope.accountGroupId,lead.roleId,lead.id,lead.version);
  return {entity:{id:lead.id,version:lead.version+1},required:[0],statements:[statement,
    recordEvent(db,scope,"followup",id,lead.version+1,"withdraw",now,reason)]};
}
