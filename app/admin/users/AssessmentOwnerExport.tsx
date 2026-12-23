'use client';
import {useState} from 'react';
import {Download} from 'lucide-react';
import {tenantFetch} from '../../../lib/client/tenantFetch';
import {Button} from '../../components/ui/Button';
import {InlineNotice} from '../../components/ui/InlineNotice';
import {useDialogs} from '../../components/DialogProvider';

export function AssessmentOwnerExport(){
  const dialogs=useDialogs();
  const [exporting,setExporting]=useState(''),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const download=async(includeAnswers:boolean)=>{
    if(exporting)return;
    if(includeAnswers&&!(await dialogs.confirm({
      title:'导出包含原始作答的资料？',
      description:'原始作答包含个人自述内容，请妥善保存。',
      confirmLabel:'继续导出',tone:'danger',
    })))return;
    setExporting(includeAnswers?'answers':'results');setError('');setNotice('');
    try{
      const response=await tenantFetch(`/api/personal-assessment/export${includeAnswers?'?include=answers':''}`);
      if(!response.ok){
        const value=await response.json() as {error?:string};
        throw new Error(value.error||'导出暂未完成，请稍后重试。');
      }
      const encoded=response.headers.get('Content-Disposition')?.match(/filename\*=UTF-8''([^;]+)/i)?.[1];
      const filename=encoded?decodeURIComponent(encoded):'全部测评结果.zip';
      const url=URL.createObjectURL(await response.blob());
      const link=document.createElement('a');link.href=url;link.download=filename;document.body.appendChild(link);
      try{link.click();}finally{link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);}
      const count=Number(response.headers.get('X-Assessment-Count'));
      const included=response.headers.get('X-Assessment-Answers')==='included';
      const skipped=Number(response.headers.get('X-Assessment-Answers-Skipped'));
      setNotice(`已导出 ${count} 份测评结果。${included?'原始答卷见压缩包中的“原始作答.xlsx”。':''}${skipped?`有 ${skipped} 份历史答卷无法读取。`:''}`);
    }catch(caught){setError(caught instanceof Error?caught.message:'导出暂未完成，请稍后重试。');}
    finally{setExporting('');}
  };
  return <>
    <div className="assessment-export-actions">
      <Button loading={exporting==='results'} disabled={Boolean(exporting)} icon={<Download size={16}/>} onClick={()=>void download(false)}>{exporting==='results'?'正在导出…':'导出全部测评结果'}</Button>
      <Button loading={exporting==='answers'} disabled={Boolean(exporting)} icon={<Download size={16}/>} variant="secondary" onClick={()=>void download(true)}>{exporting==='answers'?'正在导出…':'导出全部答卷和结果'}</Button>
    </div>
    {error&&<InlineNotice tone="error">{error}</InlineNotice>}
    {notice&&<p className="review-export-status" role="status">{notice}</p>}
  </>;
}
