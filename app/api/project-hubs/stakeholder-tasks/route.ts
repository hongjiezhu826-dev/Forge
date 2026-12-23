import {getStakeholderTaskContext,createStakeholderTask} from '../../../../db/projectStakeholderTasks';
import {stakeholderRoute,stakeholderParam,stakeholderBody,stakeholderAction} from '../stakeholderRoute';
export const runtime='edge';
export async function GET(request:Request){return stakeholderRoute(request,(db,actor)=>getStakeholderTaskContext(db,actor,{projectId:stakeholderParam(request,'projectId'),stakeholderId:stakeholderParam(request,'stakeholderId')}));}
export async function POST(request:Request){return stakeholderRoute(request,async(db,actor)=>createStakeholderTask(db,actor,stakeholderAction(await stakeholderBody(request),['create'])),201);}
