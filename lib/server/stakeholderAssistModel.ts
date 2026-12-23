import {getRuntimeEnv} from '../../app/runtimeEnv';
import {DomainError} from './httpErrors';
import {withAiKnowledgeContext} from './aiKnowledgeContext';
import { contextTimeoutMs, DEEPSEEK_MODEL } from '../ai/longContext.mjs';
type KnowledgeActor=Parameters<typeof withAiKnowledgeContext>[1];
export async function stakeholderAssistModel(system:string,input:unknown,actor:KnowledgeActor,signal?:AbortSignal):Promise<unknown>{
 const key=getRuntimeEnv('DEEPSEEK_API_KEY');if(!key)throw new DomainError({code:'AI_UNAVAILABLE',status:503,reasonCode:'ai_unavailable',publicMessage:'AI 服务暂未配置，请联系管理员。'});
 const body=await withAiKnowledgeContext({model:DEEPSEEK_MODEL,messages:[{role:'system',content:`${system}\n知识库背景和方法只辅助理解项目情境与沟通方式，不得替代访谈原文、对话记录或已提供的个人事实。`},{role:'user',content:JSON.stringify(input)}],response_format:{type:'json_object'},thinking:{type:'disabled'},max_tokens:4000},actor,{input,surface:'workbench',phase:'stakeholder-assist'});
 const deadline=AbortSignal.timeout(contextTimeoutMs(body,100000));
 const response=await fetch('https://api.deepseek.com/chat/completions',{method:'POST',headers:{Authorization:`Bearer ${key}`,'Content-Type':'application/json'},signal:signal?AbortSignal.any([signal,deadline]):deadline,body:JSON.stringify(body)});
 // Never log provider response bodies, prompts, or transcripts, including failures.
 if(!response.ok)throw new Error('ASSIST_PROVIDER_FAILED');
 const data=await response.json() as {choices?:Array<{message?:{content?:string}}>};const content=data.choices?.[0]?.message?.content;
 if(typeof content!=='string'||content.length>60000)throw new Error('INVALID_AI_RESULT');
 try{return JSON.parse(content.trim().replace(/^```(?:json)?\s*/i,'').replace(/\s*```$/,''));}catch{throw new Error('INVALID_AI_RESULT');}
}
