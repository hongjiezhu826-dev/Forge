import {lensBody,lensRoute} from '../../lensRoute';
import {getComparison} from '../../../../../db/projectDeliverableComparisons';
import {lensScope,boundedString} from '../../../../../db/projectDeliverableLensAccess';
import {runAiRunNow} from '../../../../../features/ai/executionContext';
import {expectedHttpError} from '../../../../../lib/server/httpErrors';
export const POST=(request:Request)=>lensRoute(request,async(db,session)=>{
 const body=await lensBody(request),id=boundedString(body.id,160),detail=await getComparison(db,session,id);
 if(!detail.capabilities.canDecide)throw expectedHttpError('access_denied');
 if(!detail.capabilities.canExecute)throw expectedHttpError('state_conflict');const scope=await lensScope(db,session);
 const a=await db.prepare('SELECT central_run_id FROM project_deliverable_comparison_attempts WHERE account_group_id=? AND comparison_id=? AND attempt=?').bind(scope.accountGroupId,id,detail.run.attempt).first<{central_run_id:string}>();if(!a?.central_run_id)throw expectedHttpError('state_conflict');
 await runAiRunNow({id:a.central_run_id,store:'generic',accountGroupId:scope.accountGroupId});return getComparison(db,session,id);
});
