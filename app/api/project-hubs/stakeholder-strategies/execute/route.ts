import {stakeholderAction,stakeholderBody,stakeholderRoute} from '../../stakeholderRoute';
import {executableStakeholderStrategy,getStakeholderStrategy} from '../../../../../db/projectStakeholderStrategies';
import {runAiRunNow} from '../../../../../features/ai/executionContext';
export const POST=(request:Request)=>stakeholderRoute(request,async(db,actor)=>{
 const input=stakeholderAction(await stakeholderBody(request),['execute']);const ref=await executableStakeholderStrategy(db,actor,input);
 await runAiRunNow(ref);return getStakeholderStrategy(db,actor,input);
});
