import { getAcceptanceComments, saveAcceptanceComments } from '../../../../db/projectAcceptance';
import { lensBody, lensParam, lensRoute } from '../lensRoute';

export const runtime='edge';
export async function GET(request:Request){return lensRoute(request,(db,session)=>getAcceptanceComments(db,session,lensParam(request,'deliverableId')));}
export async function POST(request:Request){return lensRoute(request,async(db,session)=>saveAcceptanceComments(db,session,await lensBody(request) as Parameters<typeof saveAcceptanceComments>[2]),201);}
