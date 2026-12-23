import {lensBody,lensRoute} from '../lensRoute';
import {overrideAcceptanceCheck} from '../../../../db/projectDeliverableComparisons';
import type {OverrideAcceptanceCheckInput} from '../../../../lib/projects/diff/comparison-contracts';
export const PATCH=(request:Request)=>lensRoute(request,async(db,session)=>overrideAcceptanceCheck(db,session,await lensBody(request) as OverrideAcceptanceCheckInput));
