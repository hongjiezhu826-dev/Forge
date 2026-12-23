import {stakeholderAction,stakeholderBody,stakeholderParam,stakeholderRoute} from '../stakeholderRoute';
import {createStakeholderStrategy,deleteStakeholderStrategy,getStakeholderStrategy,listStakeholderStrategies,updateStakeholderStrategy} from '../../../../db/projectStakeholderStrategies';
export const GET=(request:Request)=>stakeholderRoute(request,(db,actor)=>{
 const projectId=stakeholderParam(request,'projectId'),runId=stakeholderParam(request,'runId',true);
 return runId?getStakeholderStrategy(db,actor,{projectId,runId}):listStakeholderStrategies(db,actor,{projectId,stakeholderId:stakeholderParam(request,'stakeholderId'),cursor:stakeholderParam(request,'cursor',true)});
});
export const POST=(request:Request)=>stakeholderRoute(request,async(db,actor)=>createStakeholderStrategy(db,actor,stakeholderAction(await stakeholderBody(request),['create'])),201);
export const PATCH=(request:Request)=>stakeholderRoute(request,async(db,actor)=>{const body=await stakeholderBody(request);const action=String(body.action);const input=stakeholderAction(body,['cancel','retry','visibility','delete']);return action==='delete'?deleteStakeholderStrategy(db,actor,input):updateStakeholderStrategy(db,actor,body);});
