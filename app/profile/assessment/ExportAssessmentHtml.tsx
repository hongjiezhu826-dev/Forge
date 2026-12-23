'use client';

import {useState} from 'react';
import {Download} from 'lucide-react';
import type {AssessmentReport} from '../../../lib/assessment/contracts';
import type {AssessmentResultExport} from '../../../lib/assessment/resultExport';
import {Button} from '../../components/ui/Button';
import {InlineNotice} from '../../components/ui/InlineNotice';

type ReportSource={report:AssessmentReport;completedAt:string;ownerRecord?:AssessmentResultExport};

export async function downloadAssessmentHtml({report,completedAt,ownerRecord}:ReportSource){
  const {assessmentReportHtml}=await import('../../../lib/assessment/reportHtml');
  const identity=ownerRecord?{name:ownerRecord.displayName,username:ownerRecord.username,userId:ownerRecord.userId,
    assessmentId:ownerRecord.id,instrumentVersion:ownerRecord.instrumentVersion,model:ownerRecord.model}:undefined;
  const html=assessmentReportHtml(report,completedAt,identity);
  saveHtml(html,'个人测评报告',completedAt.slice(0,10),ownerRecord);
}

export async function downloadAssessmentAnswers(item:AssessmentResultExport){
  const {assessmentAnswerHtml}=await import('../../../lib/assessment/answerHtml');
  const date=new Date(item.completedAt).toLocaleDateString('sv-SE',{timeZone:'Asia/Shanghai'});
  saveHtml(assessmentAnswerHtml(item),'个人测评答卷',date,item);
}

function saveHtml(html:string, title:string, date:string, ownerRecord?:AssessmentResultExport){
  const link=document.createElement('a');
  const url=URL.createObjectURL(new Blob(['\uFEFF',html],{type:'text/html;charset=utf-8'}));
  const prefix=ownerRecord?ownerRecord.displayName.replace(/[\\/:*?"<>|]/g,'_')+'-':'';
  link.download=prefix+title+'-'+date+(ownerRecord?'-'+ownerRecord.id.slice(0,8):'')+'.html';
  link.href=url;document.body.appendChild(link);
  try{link.click();}finally{link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);}
}

export function ExportAssessmentHtml(source:ReportSource){
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  async function download(){
    setBusy(true);setError('');
    try{
      await downloadAssessmentHtml(source);
    }catch{setError('HTML 报告导出失败，请重新导出。');}
    finally{setBusy(false);}
  }
  return <>
    <Button loading={busy} disabled={busy} icon={<Download size={16}/>} onClick={()=>void download()}>{busy?'正在导出…':'导出 HTML 报告'}</Button>
    {error&&<InlineNotice tone="error">{error}</InlineNotice>}
  </>;
}
