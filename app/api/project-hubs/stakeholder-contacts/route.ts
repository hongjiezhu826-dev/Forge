import {createStakeholderContact,listStakeholderContacts} from '../../../../db/projectStakeholderContacts';
import {stakeholderAction,stakeholderBody,stakeholderParam,stakeholderRoute} from '../stakeholderRoute';

export const runtime='edge';
export async function GET(request:Request){return stakeholderRoute(request,(db,session)=>listStakeholderContacts(db,session,{
  projectId:stakeholderParam(request,'projectId'),stakeholderId:stakeholderParam(request,'stakeholderId'),cursor:stakeholderParam(request,'cursor',true)||undefined,
}));}
export async function POST(request:Request){return stakeholderRoute(request,async(db,session)=>createStakeholderContact(db,session,stakeholderAction(await stakeholderBody(request),['create'])),201);}
