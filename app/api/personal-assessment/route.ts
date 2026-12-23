import {env} from 'cloudflare:workers';
import {NextRequest} from 'next/server';
import {getAuthenticatedUserFromRequest,unauthorizedResponse} from '../../auth/singleUserAuth';
import {requireTenantScope} from '../../auth/accountGroupContext';
import {addAssessmentFollowUp,assessmentActivity,cancelAssessment,deleteAssessment,executeAssessment,getAssessment,getAssessmentAnswers,listAssessments,regenerateAssessmentInterview,saveAssessment,startAssessment,upgradeAssessment} from '../../../db/personalAssessment';
import {ceilingAssessmentActivity} from '../../../db/ceilingAssessment';
import {combinedAssessmentActivity} from '../../../db/combinedAssessment';
import {assessmentPromptExport} from '../../../lib/server/assessmentPromptExport';
import {backgroundScheduler} from '../../../lib/server/backgroundTasks';
import {assessmentFollowUp,personalAssessmentModel,requireAssessmentModel} from '../../../lib/server/personalAssessmentModel';
import {readBoundedJson} from '../../../lib/server/readBoundedJson';
import {errorResponse,expectedHttpError} from '../../../lib/server/httpErrors';

export const runtime='edge';
const headers={'Cache-Control':'private, no-store'};
const failure=(request:Request,error:unknown)=>errorResponse({request,route:'/api/personal-assessment',error,fallbackCode:'ASSESSMENT_UNAVAILABLE',fallbackMessage:'测评暂时无法处理，请稍后重试。已保存的作答仍会保留。'});
export async function GET(request:NextRequest){try{
  const session=await getAuthenticatedUserFromRequest(request);if(!session)return unauthorizedResponse(request);
  if(session.role==='visitor'||session.role==='recruitment_specialist')throw expectedHttpError('access_denied');
  const params=request.nextUrl.searchParams;
  if(params.size===1&&params.get('activity')==='1'){
    const scope=requireTenantScope(session);
    const [activity,ceilingActivity,combinedActivity]=await Promise.all([
      assessmentActivity(env.DB,scope),
      ceilingAssessmentActivity(env.DB,scope),
      combinedAssessmentActivity(env.DB,scope),
    ]);
    return Response.json({activity,ceilingActivity,combinedActivity},{headers});
  }
  if([...params.keys()].some(key=>!['id','offset','export'].includes(key))||['id','offset','export'].some(key=>params.getAll(key).length>1)||params.has('id')&&params.has('offset'))throw expectedHttpError('invalid_request');
  const scope=requireTenantScope(session);
  if(params.has('export')){
    if(params.get('export')!=='prompt'||!params.get('id')||params.has('offset'))throw expectedHttpError('invalid_request');
    const answers=await getAssessmentAnswers(env.DB,scope,params.get('id')!);
    return new Response(assessmentPromptExport(answers),{headers:{...headers,'Content-Type':'text/markdown; charset=utf-8','X-Content-Type-Options':'nosniff','Content-Disposition':`attachment; filename*=UTF-8''${encodeURIComponent('个人测评-作答与分析提示词.md')}`}});
  }
  return Response.json(params.has('id')?{item:await getAssessment(env.DB,scope,params.get('id')!)}:await listAssessments(env.DB,scope,Number(params.get('offset')??0)),{headers});
}catch(error){return failure(request,error);}}
export async function POST(request:NextRequest){try{
  const session=await getAuthenticatedUserFromRequest(request);if(!session)return unauthorizedResponse(request);
  if(session.role==='visitor'||session.role==='recruitment_specialist')throw expectedHttpError('access_denied');
  const value=await readBoundedJson(request,1048576);
  if(!value||typeof value!=='object'||Array.isArray(value))throw expectedHttpError('invalid_request');
  const body=value as Record<string,unknown>;
  if(Object.keys(body).some(key=>!['action','id','expectedVersion','answers','parentId','consent'].includes(key))||typeof body.id!=='string'||typeof body.expectedVersion!=='number')throw expectedHttpError('invalid_request');
  if((body.action==='followup'||body.action==='question'||body.action==='regenerate'||body.action==='analyze')&&body.consent!==true){
    return Response.json({error:'请先确认本次 AI 作答信息的使用范围。'},{status:400,headers});
  }
  const scope=requireTenantScope(session),id=body.id,expectedVersion=body.expectedVersion;
  if(body.action==='regenerate'){
    if('answers' in body||'parentId' in body)throw expectedHttpError('invalid_request');
    return Response.json({item:await regenerateAssessmentInterview(env.DB,scope,id,expectedVersion,request.signal,assessmentFollowUp)},{headers});
  }
  if(body.action==='followup'||body.action==='question'){
    if(typeof body.parentId!=='string')throw expectedHttpError('invalid_request');
    return Response.json({item:await addAssessmentFollowUp(env.DB,scope,id,expectedVersion,body.parentId,request.signal,assessmentFollowUp,body.action==='question'?'main':'followup')},{headers});
  }
  if(body.action==='save')return Response.json({item:await saveAssessment(env.DB,scope,{id,expectedVersion,answers:body.answers})},{headers});
  if(body.action==='upgrade')return Response.json({item:await upgradeAssessment(env.DB,scope,id,expectedVersion)},{headers});
  if(body.action==='cancel')return Response.json({item:await cancelAssessment(env.DB,scope,id,expectedVersion)},{headers});
  if(body.action==='delete'){await deleteAssessment(env.DB,scope,id,expectedVersion);return Response.json({deletedId:id},{headers});}
  if(body.action!=='analyze')throw expectedHttpError('invalid_request');
  requireAssessmentModel();const schedule=backgroundScheduler();
  const job=await startAssessment(env.DB,scope,id,expectedVersion);
  schedule(executeAssessment(env.DB,scope,job,personalAssessmentModel));
  return Response.json({item:job.item},{status:202,headers});
}catch(error){return failure(request,error);}}
