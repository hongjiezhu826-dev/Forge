import {
  createStakeholder,deleteStakeholder,deleteStakeholderHistory,getStakeholderSettings,listStakeholderHistory,listStakeholders,updateStakeholder,updateStakeholderSettings,
} from '../../../../db/projectStakeholders';
import {expectedHttpError} from '../../../../lib/server/httpErrors';
import {stakeholderAction,stakeholderBody,stakeholderParam,stakeholderRoute} from '../stakeholderRoute';

export const runtime='edge';
export async function GET(request:Request){
  return stakeholderRoute(request,(db,session)=>{
    const projectId=stakeholderParam(request,'projectId'),view=stakeholderParam(request,'view',true)||'list';
    if(view==='list')return listStakeholders(db,session,projectId);
    if(view==='settings')return getStakeholderSettings(db,session,projectId);
    if(view==='history')return listStakeholderHistory(db,session,{projectId,stakeholderId:stakeholderParam(request,'stakeholderId'),cursor:stakeholderParam(request,'cursor',true)||undefined});
    return Promise.reject(expectedHttpError('invalid_request'));
  });
}
export async function POST(request:Request){return stakeholderRoute(request,async(db,session)=>createStakeholder(db,session,stakeholderAction(await stakeholderBody(request),['create'])),201);}
export async function PATCH(request:Request){
  return stakeholderRoute(request,async(db,session)=>{
    const body=await stakeholderBody(request),action=body.action;
    if(action==='update')return updateStakeholder(db,session,stakeholderAction(body,['update']));
    if(action==='settings')return updateStakeholderSettings(db,session,stakeholderAction(body,['settings']));
    if(action==='history-delete')return deleteStakeholderHistory(db,session,stakeholderAction(body,['history-delete']));
    return stakeholderAction(body,[]);
  });
}
export async function DELETE(request:Request){return stakeholderRoute(request,async(db,session)=>deleteStakeholder(db,session,stakeholderAction(await stakeholderBody(request),['delete'])));}
