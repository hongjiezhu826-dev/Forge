import { getAcceptanceChecklist, saveAcceptanceChecklist, updateAcceptanceChecklist } from '../../../../db/projectAcceptance';
import { lensBody, lensParam, lensRoute } from '../lensRoute';

export const runtime='edge';
export async function GET(request:Request){return lensRoute(request,(db,session)=>getAcceptanceChecklist(db,session,lensParam(request,'deliverableId')));}
export async function POST(request:Request){return lensRoute(request,async(db,session)=>saveAcceptanceChecklist(db,session,await lensBody(request) as Parameters<typeof saveAcceptanceChecklist>[2]),201);}
export async function PATCH(request:Request){return lensRoute(request,async(db,session)=>updateAcceptanceChecklist(db,session,await lensBody(request) as Parameters<typeof updateAcceptanceChecklist>[2]));}
