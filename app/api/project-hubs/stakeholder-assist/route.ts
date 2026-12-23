import {stakeholderRoute,stakeholderParam} from '../stakeholderRoute';
import {readBoundedJson} from '../../../../lib/server/readBoundedJson';
import {decideInterview,listAssistData} from '../../../../db/projectStakeholderAssist';
import {runStakeholderAssist} from '../../../../db/projectStakeholderAssistAi';
import {stakeholderAssistModel} from '../../../../lib/server/stakeholderAssistModel';
import {expectedHttpError} from '../../../../lib/server/httpErrors';
export function GET(request:Request){return stakeholderRoute(request,(db,actor)=>listAssistData(db,actor,stakeholderParam(request,'projectId')));}
export function POST(request:Request){return stakeholderRoute(request,async(db,actor)=>{
 const body=await readBoundedJson(request,140000);if(!body||typeof body!=='object'||Array.isArray(body))throw expectedHttpError('invalid_request');
 const input=body as Record<string,unknown>;
 if(input.action==='decide')return decideInterview(db,actor,input);
 return runStakeholderAssist(db,actor,input,(system,payload)=>stakeholderAssistModel(system,payload,actor,request.signal));
});}
