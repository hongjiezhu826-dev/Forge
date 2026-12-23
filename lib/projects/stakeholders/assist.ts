export type Fragment={id:string;text:string};
export type InterviewSuggestion={name:string;power:number;support:number;concerns:string[];fragmentId:string;quote:string;evidenceStart:number;evidenceEnd:number};
export type MapPoint={id:string;name:string;orgRole?:string;power:number;support:number;positioned:boolean};
export type StageSnapshot={id:string;stage:string;createdAt:string;points:MapPoint[]};
export type InterviewCandidate=InterviewSuggestion&{id:string;status:string;targetId:string;targetRevision:number;fragmentText:string};
export function boundedText(v:unknown,max:number){if(typeof v!=='string'||!v.trim()||v.length>max)throw new Error('INVALID_ASSIST_INPUT');return v.trim();}
export function parseFragments(v:unknown):Fragment[]{
 if(!Array.isArray(v)||!v.length||v.length>30)throw new Error('INVALID_ASSIST_INPUT');
 const rows=v.map(f=>({id:boundedText(f?.id,200),text:boundedText(f?.text,4000)}));
 if(new Set(rows.map(f=>f.id)).size!==rows.length||rows.reduce((n,f)=>n+f.text.length,0)>24000)throw new Error('INVALID_ASSIST_INPUT');return rows;
}
export function parseInterviewResult(v:unknown,fragments:Fragment[]):InterviewSuggestion[]{
 const rows=(v as {suggestions?:unknown})?.suggestions;if(!Array.isArray(rows)||rows.length>20)throw new Error('INVALID_AI_RESULT');
 return rows.map(row=>{
  const name=boundedText(row.name,120),quote=boundedText(row.quote,1200),fragmentId=boundedText(row.fragmentId,200);
  if(![row.power,row.support].every(n=>Number.isInteger(n)&&n>=0&&n<=10)||!Array.isArray(row.concerns)||row.concerns.length>5)throw new Error('INVALID_AI_RESULT');
  const text=fragments.find(f=>f.id===fragmentId)?.text,start=text?.indexOf(quote)??-1;
  if(start<0)throw new Error('INVALID_AI_EVIDENCE');
  return {name,power:row.power,support:row.support,concerns:row.concerns.map((s:unknown)=>boundedText(s,400)),fragmentId,quote,evidenceStart:start,evidenceEnd:start+quote.length};
 });
}
export function parseConversation(v:unknown):Array<{role:'user'|'assistant';content:string}>{
 if(!Array.isArray(v)||!v.length||v.length>40)throw new Error('INVALID_ASSIST_INPUT');
 const messages=v.map(m=>{if(!m||!['user','assistant'].includes(m.role))throw new Error('INVALID_ASSIST_INPUT');return {role:m.role as 'user'|'assistant',content:boundedText(m.content,4000)};});
 if(messages.reduce((n,m)=>n+m.content.length,0)>24000)throw new Error('INVALID_ASSIST_INPUT');return messages;
}
export function compareSnapshots(before:MapPoint[],after:MapPoint[]){
 return [...new Set([...before,...after].map(p=>p.id))].map(id=>{
  const a=before.find(p=>p.id===id),b=after.find(p=>p.id===id);
  return {id,name:(b??a)!.name,before:a,after:b,change:!a?'added':!b?'removed':a.power!==b.power||a.support!==b.support||a.positioned!==b.positioned?'changed':'unchanged',powerDelta:a&&b?b.power-a.power:null,supportDelta:a&&b?b.support-a.support:null};
 });
}
