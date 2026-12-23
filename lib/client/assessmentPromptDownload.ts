import {tenantFetch} from './tenantFetch';

export async function downloadAssessmentPrompt(id:string):Promise<void>{
 const response=await tenantFetch(`/api/personal-assessment?id=${encodeURIComponent(id)}&export=prompt`);
 if(!response.ok){const body=await response.json().catch(()=>null) as {error?:unknown}|null;throw new Error(typeof body?.error==='string'?body.error:'提示词导出未完成，请重试。');}
 const url=URL.createObjectURL(await response.blob());
 try{const link=document.createElement('a');link.href=url;link.download='个人测评-作答与分析提示词.md';document.body.appendChild(link);link.click();link.remove();}
 finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}
}
