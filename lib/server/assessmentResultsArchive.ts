import JSZip from 'jszip';
import * as XLSX from 'xlsx';
import type {AssessmentResultExport} from '../assessment/resultExport';
import {assessmentAnswerRows} from '../assessment/answerRows';
import {POTENTIAL_DIMENSIONS} from '../assessment/profile';
import {assessPotentialTier,POTENTIAL_TIER_EXPORT_NOTE} from '../assessment/potentialTier';
import {assessmentReportHtml} from '../assessment/reportHtml';
import {DomainError} from './httpErrors';

const safeFilename=(value:string)=>value.replace(/[\\/:*?"<>|\u0000-\u001f]/g,'_').replace(/[. ]+$/g,'').slice(0,60)||'未命名';
function csvCell(value:string|number){
  const text=String(value);
  // Quoting CSV alone does not prevent spreadsheet formula execution.
  const safe=/^\s*[=+\-@]|^[\t\r\n]/.test(text)?`'${text}`:text;
  return `"${safe.replace(/"/g,'""')}"`;
}
export async function assessmentResultsArchive(results:AssessmentResultExport[],enterprise:{id:string;name:string},exportedAt=new Date().toISOString(),options:{includeAnswers?:boolean}={}){
  if(!results.length)throw new DomainError({code:'ASSESSMENT_EXPORT_EMPTY',status:404,reasonCode:'assessment_export_empty',publicMessage:'当前企业暂无已完成的测评结果。'});
  const requested=Boolean(options.includeAnswers);
  const includeAnswers=requested&&results.some(result=>result.answers);
  const skippedAnswers=requested?results.length-results.filter(result=>result.answers).length:0;
  const zip=new JSZip();
  const header=['姓名','账号','创建时间','开始分析时间','报告完成时间',...POTENTIAL_DIMENSIONS.map(d=>d.label),'内部潜力档位','画像特征','判定断言','平均分','核心五维分','薄弱项','有效评分维度数','达到4分维度数','低于3分维度数','HTML 报告'];
  const rows:Array<Array<string|number>>=[header];
  const exported=results.map((result,index)=>{
    const internalPotentialTier=assessPotentialTier(result.report.profile);
    const reportFile=`报告/${String(index+1).padStart(4,'0')}-${safeFilename(result.displayName)}.html`;
    zip.file(reportFile,'\uFEFF'+assessmentReportHtml(result.report,result.completedAt,{
      name:result.displayName,username:result.username,userId:result.userId,assessmentId:result.id,
      instrumentVersion:result.instrumentVersion,model:result.model,
    }));
    rows.push([result.displayName,result.username,result.createdAt,result.startedAt,result.completedAt,
      ...POTENTIAL_DIMENSIONS.map(d=>result.report.profile?.dimensions.find(item=>item.id===d.id)?.score??''),
      internalPotentialTier.label,internalPotentialTier.pattern,internalPotentialTier.assertion,
      internalPotentialTier.basis.averageScore??'',internalPotentialTier.basis.coreAverageScore??'',
      internalPotentialTier.basis.weakDimensionIds.map(id=>POTENTIAL_DIMENSIONS.find(d=>d.id===id)!.label).join('、'),
      internalPotentialTier.basis.validScoreCount,internalPotentialTier.basis.atLeast4Count,internalPotentialTier.basis.below3Count,reportFile]);
    // Raw answers live only in 原始作答.json; the summary archive must never carry them.
    const {answers:excludedAnswers,...resultWithoutAnswers}=result;
    void excludedAnswers;
    return {...resultWithoutAnswers,internalPotentialTier,reportFile};
  });
  zip.file('测评结果汇总.csv','\uFEFF'+rows.map(row=>row.map(csvCell).join(',')).join('\r\n'));
  zip.file('完整结果.json',JSON.stringify({enterprise,exportedAt,results:exported},null,2));
  if(includeAnswers)zip.file('原始作答.json',JSON.stringify({enterprise,exportedAt,
    note:'此文件包含测评原始作答，仅限本企业所有者和站点管理员核对。个人报告不含原始作答。',
    results:results.filter(result=>result.answers).map(result=>({id:result.id,userId:result.userId,username:result.username,
      displayName:result.displayName,instrumentVersion:result.instrumentVersion,createdAt:result.createdAt,
      completedAt:result.completedAt,answers:result.answers}))},null,2));
  if(includeAnswers){
    // Readable question/answer sheet: the JSON stays machine readable, this one is for people.
    const qa:Array<Record<string,string>>=[];
    for(const result of results.filter(item=>item.answers)){
      const answers=result.answers!;
      const base={姓名:result.displayName,账号:result.username,完成时间:result.completedAt};
      for(const row of assessmentAnswerRows(answers,result.id)){
        if(row.answer.trim())qa.push({...base,题型:row.kind,
          题目:row.instruction ? row.instruction+' '+row.text : row.text,作答:row.answer});
      }
    }
    const sheet=XLSX.utils.json_to_sheet(qa);
    sheet['!cols']=[{wch:10},{wch:16},{wch:26},{wch:8},{wch:56},{wch:60}];
    const workbook=XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook,sheet,'原始作答');
    zip.file('原始作答.xlsx',new Uint8Array(XLSX.write(workbook,{type:'array',bookType:'xlsx'}) as ArrayBuffer));
  }
  const scopeNote=includeAnswers
    ?`导出范围为当前企业；包含原始作答，不含未完成的测评与分析提示词。${skippedAnswers?`其中 ${skippedAnswers} 份历史记录缺少可解析的原始作答，已跳过。`:''}原始作答属于个人自述资料，请仅用于治理核对，并按个人信息管理要求保存。`
    :requested&&skippedAnswers
      ?`导出范围为当前企业；本次请求包含原始作答，但 ${skippedAnswers} 份历史记录均缺少可解析的原始作答，因此未生成原始作答文件；不含未完成的测评与分析提示词。`
      :'导出范围为当前企业；不包含未完成的测评、原始作答或分析提示词。';
  zip.file('导出说明.txt',`企业：${enterprise.name}\n导出时间：${exportedAt}\n已完成测评：${results.length} 份（保留每人的全部已完成记录）。\n\n测评结果汇总.csv：人员、时间、八维评分与内部潜力分档，可用电子表格打开。\n报告目录：每份报告均可离线打开，保留图表、目录和正文。\n完整结果.json：保存完整报告结构与分析内容；internalPotentialTier 为独立的内部判定及计数依据。${includeAnswers?'\n原始作答.json：治理导出专用，按测评逐条列出题目版本与原始作答，不与个人报告合并。原始作答.xlsx：同样的作答内容按“题目—作答”整理成表格，可直接用 Excel 打开筛选。':''}\n\n分数来自保存的报告，空白表示该历史报告未提供该维度的数字评分。\n\n${POTENTIAL_TIER_EXPORT_NOTE}\n\n${scopeNote}\n文件包含个人测评结果，请妥善保存。\n`);
  return {
    bytes:await zip.generateAsync({type:'uint8array',compression:'DEFLATE'}),
    filename:`${safeFilename(enterprise.name)}-${includeAnswers?'全部测评结果（含原始作答）':'全部测评结果'}-${exportedAt.replace(/[-:]/g,'').slice(0,15)}.zip`,
    count:results.length,
    answersIncluded:includeAnswers,
    skippedAnswers,
  };
}
