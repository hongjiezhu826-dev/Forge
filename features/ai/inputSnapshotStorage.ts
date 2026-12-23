import {DomainError} from '../../lib/server/httpErrors';
import type {AiRunRef} from './runTypes';

export const MAX_AI_SNAPSHOT_BYTES=24_000_000;
const MARKER='$forgeAiTextV1',PART_CHARACTERS=32000,INLINE_CHARACTERS=2048,MAX_PROJECTION_BYTES=900000;
type Chunk={textId:number;index:number;json:string};
type Reference={accountGroupId:string;store:AiRunRef['store'];id:string};
const byteLength=(value:string)=>new TextEncoder().encode(value).length;
const invalid=(message='AI 上下文无法完整读取，请重新发起。')=>new DomainError({code:'AI_CONTEXT_INVALID',status:409,reasonCode:'ai_context_invalid',publicMessage:message});
async function hash(text:string){return [...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(text))))].map(v=>v.toString(16).padStart(2,'0')).join('');}
export function serializeAiInput(value:unknown):string{
 const text=JSON.stringify(value??{});
 if(byteLength(text)>MAX_AI_SNAPSHOT_BYTES)throw new DomainError({code:'AI_CONTEXT_TOO_LARGE',status:413,reasonCode:'ai_context_too_large',publicMessage:'本次材料超过上下文保存容量，请减少选入的材料后重试。没有截断原文。'});
 return text;
}

/** Long prose moves to chunks. Source IDs, storage references and authorization metadata stay queryable. */
export async function prepareAiInput(value:unknown):Promise<{serialized:string;chunks:Chunk[]}>{
 const original=serializeAiInput(value),offload=byteLength(original)>700000;
 const normalized:unknown=JSON.parse(original),chunks:Chunk[]=[];let textId=0,nodes=0;
 async function visit(item:unknown,depth=0,protectedValue=false):Promise<unknown>{
  if(depth>35||++nodes>100000)throw invalid('本次材料结构过于复杂，请减少选入的条目后重试。');
  if(offload&&typeof item==='string'&&item.length>INLINE_CHARACTERS&&!protectedValue){
   const id=textId++;let index=0;
   for(let start=0;start<item.length;){let end=Math.min(start+PART_CHARACTERS,item.length);if(end<item.length&&/[\uD800-\uDBFF]/u.test(item[end-1])&&/[\uDC00-\uDFFF]/u.test(item[end]))end--;
    chunks.push({textId:id,index:index++,json:JSON.stringify(item.slice(start,end))});start=end;}
   if(chunks.length>1000)throw invalid('本次材料分段过多，请减少选入的材料后重试。');
   return {[MARKER]:id,parts:index,hash:await hash(item)};
  }
  if(Array.isArray(item)){const result:unknown[]=[];for(const child of item)result.push(await visit(child,depth+1,protectedValue));return result;}
  if(item&&typeof item==='object'){
   if(Object.hasOwn(item,MARKER))throw invalid('输入包含保留的内部字段，请重新选择材料。');
   const result:Array<[string,unknown]>=[];
   for(const [key,child] of Object.entries(item))result.push([key,await visit(child,depth+1,protectedValue||key==='metadata'||key==='sourceBinding'||/^(?:id|objectKey|object_key|sourceObjectKey|source_object_key|avatarKey|avatar_key)$|(?:Id|_id)$/u.test(key))]);
   return Object.fromEntries(result);
  }
  return item;
 }
 const serialized=JSON.stringify(await visit(normalized));
 if(byteLength(serialized)>MAX_PROJECTION_BYTES)throw invalid('本次结构化条目过多，请减少选入的条目后重试。长文本无需删减。');
 return {serialized,chunks};
}
export function aiInputChunkWrites(db:D1Database,ref:Reference,chunks:Chunk[]){
 return chunks.map(c=>db.prepare('INSERT INTO forge_ai_input_chunks(account_group_id,run_store,run_id,text_id,chunk_index,content_json) VALUES(?,?,?,?,?,?)').bind(ref.accountGroupId,ref.store,ref.id,c.textId,c.index,c.json));
}

/** Only call after the parent run's existing authorization checks. Never accept a reference from input JSON. */
export async function readAiInput(db:D1Database,ref:Reference,serialized:unknown):Promise<unknown>{
 if(typeof serialized!=='string'||!serialized)return serialized??{};
 let root:unknown;try{root=JSON.parse(serialized);}catch{throw invalid();}
 if(!serialized.includes(`"${MARKER}"`))return root;
 if(!ref.accountGroupId||!ref.id||!['generic','recruitment'].includes(ref.store))throw invalid();
 let total=0,nodes=0;
 async function visit(value:unknown,depth=0):Promise<unknown>{
  if(depth>35||++nodes>100000)throw invalid();
  if(Array.isArray(value)){const result:unknown[]=[];for(const child of value)result.push(await visit(child,depth+1));return result;}
  if(value&&typeof value==='object'){
   const v=value as Record<string,unknown>;
   if(Object.hasOwn(v,MARKER)){
    if(Object.keys(v).length!==3||!Number.isSafeInteger(v[MARKER])||Number(v[MARKER])<0||!Number.isSafeInteger(v.parts)||Number(v.parts)<1||Number(v.parts)>1000||typeof v.hash!=='string'||!/^[a-f0-9]{64}$/.test(v.hash))throw invalid();
    const parts:string[]=[];
    for(let start=0;start<Number(v.parts);start+=8){
     const count=Math.min(8,Number(v.parts)-start);
     const rows=await db.prepare('SELECT chunk_index,content_json FROM forge_ai_input_chunks WHERE account_group_id=? AND run_store=? AND run_id=? AND text_id=? AND chunk_index>=? AND chunk_index<? ORDER BY chunk_index').bind(ref.accountGroupId,ref.store,ref.id,v[MARKER],start,start+count).all<{chunk_index:number;content_json:string}>();
     if(rows.results.length!==count)throw invalid();
     for(const [index,row] of rows.results.entries()){
      if(row.chunk_index!==start+index)throw invalid();
      total+=byteLength(row.content_json);if(total>MAX_AI_SNAPSHOT_BYTES+10000)throw invalid();
      let part:unknown;try{part=JSON.parse(row.content_json);}catch{throw invalid();}
      if(typeof part!=='string'||part.length>PART_CHARACTERS)throw invalid();parts.push(part);
     }
    }
    const text=parts.join('');if(await hash(text)!==v.hash)throw invalid();return text;
   }
   const result:Array<[string,unknown]>=[];for(const [key,child] of Object.entries(v))result.push([key,await visit(child,depth+1)]);return Object.fromEntries(result);
  }
  return value;
 }
 return visit(root);
}
