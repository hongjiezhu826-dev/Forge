import type { ApprovedOfferSource } from '../../lib/server/feishuOfferApprovals';

export type StandaloneOfferBinding={key:string;groupId:string;tenantKey:string;appId:string;approvalCode:string;instanceCode:string;sourceHash:string;reusedCandidateId?:string};
export type StandaloneOfferApplication={id:string;candidate_id:string;source:string;requisition_id:string;requisition_status:string;requisition_legacy_id:string;application_legacy_id:string;candidate_legacy_id:string;job_profile_payload:string};
export async function standaloneOfferBinding(source:ApprovedOfferSource):Promise<StandaloneOfferBinding>{
 const identity=[source.groupId,source.tenantKey,source.appId,source.approvalCode,source.instanceCode];
 const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(identity)));
 const key=Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
 return {key,groupId:source.groupId,tenantKey:source.tenantKey,appId:source.appId,approvalCode:source.approvalCode,instanceCode:source.instanceCode,sourceHash:source.sourceHash};
}
export function storedStandaloneOfferBinding(app:StandaloneOfferApplication):StandaloneOfferBinding|null{
 if(app.source!=='standalone_offer'||app.requisition_status!=='offer_standalone')return null;
 let value:StandaloneOfferBinding;try{value=JSON.parse(app.job_profile_payload).standaloneOffer;}catch{return null;}
 if(!value||!['key','groupId','tenantKey','appId','approvalCode','instanceCode','sourceHash'].every(key=>typeof value[key as keyof StandaloneOfferBinding]==='string'&&value[key as keyof StandaloneOfferBinding]))return null;
 const legacy=`standalone-offer:${value.key}`;
 if(!/^[a-f0-9]{64}$/.test(value.key)||app.id!==`ASO-${value.key}`||(value.reusedCandidateId ? value.reusedCandidateId!==app.candidate_id : app.candidate_id!==`CSO-${value.key}`)||app.requisition_id!==`RSO-${value.key}`||app.requisition_legacy_id!==legacy||app.application_legacy_id!==legacy||(!value.reusedCandidateId&&app.candidate_legacy_id!==legacy))return null;
 return value;
}
export function standaloneSourceMatches(app:StandaloneOfferApplication,source:ApprovedOfferSource){
 const binding=storedStandaloneOfferBinding(app);
 return Boolean(binding&&(['groupId','tenantKey','appId','approvalCode','instanceCode','sourceHash'] as const).every(key=>binding[key]===source[key]));
}
