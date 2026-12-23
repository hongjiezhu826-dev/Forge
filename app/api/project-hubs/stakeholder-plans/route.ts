import {listStakeholderPlans,saveStakeholderPlan} from '../../../../db/projectStakeholderPlans';
import {stakeholderRoute,stakeholderParam,stakeholderBody,stakeholderAction} from '../stakeholderRoute';
export const runtime='edge';
export async function GET(request:Request){return stakeholderRoute(request,(db,actor)=>listStakeholderPlans(db,actor,{projectId:stakeholderParam(request,'projectId'),savedOnly:new URL(request.url).searchParams.get('savedOnly')==='true'}));}
export async function POST(request:Request){return stakeholderRoute(request,async(db,actor)=>saveStakeholderPlan(db,actor,stakeholderAction(await stakeholderBody(request),['save'])));}
