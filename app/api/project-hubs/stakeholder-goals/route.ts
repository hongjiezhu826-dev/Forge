import {getStakeholderGoal,saveStakeholderGoal} from '../../../../db/projectStakeholderGoals';
import {stakeholderRoute,stakeholderParam,stakeholderBody,stakeholderAction} from '../stakeholderRoute';
export const runtime='edge';
export async function GET(request:Request){return stakeholderRoute(request,(db,actor)=>getStakeholderGoal(db,actor,{projectId:stakeholderParam(request,'projectId'),stakeholderId:stakeholderParam(request,'stakeholderId')}));}
export async function POST(request:Request){return stakeholderRoute(request,async(db,actor)=>saveStakeholderGoal(db,actor,stakeholderAction(await stakeholderBody(request),['save'])),201);}
