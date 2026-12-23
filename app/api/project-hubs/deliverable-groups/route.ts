import { createDeliverableGroup, listDeliverableGroups } from '../../../../db/projectDeliverableGroups';
import { lensBody, lensParam, lensRoute } from '../lensRoute';

export const runtime='edge';
export async function GET(request:Request){return lensRoute(request,(db,session)=>listDeliverableGroups(db,session,lensParam(request,'projectId'),new URL(request.url).searchParams.get('taskId')||undefined));}
export async function POST(request:Request){return lensRoute(request,async(db,session)=>({group:await createDeliverableGroup(db,session,await lensBody(request) as Parameters<typeof createDeliverableGroup>[2])}),201);}
