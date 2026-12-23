import {lensBody,lensParam,lensRoute} from '../lensRoute';
import {createComparison,getComparison,listComparisons,updateComparison} from '../../../../db/projectDeliverableComparisons';
import type {CreateComparisonInput,UpdateComparisonInput} from '../../../../lib/projects/diff/comparison-contracts';
export const GET=(request:Request)=>lensRoute(request,(db,session)=>new URL(request.url).searchParams.has('id')?getComparison(db,session,lensParam(request,'id')):listComparisons(db,session,lensParam(request,'groupId')));
export const POST=(request:Request)=>lensRoute(request,async(db,session)=>({run:await createComparison(db,session,await lensBody(request) as CreateComparisonInput)}),202);
export const PATCH=(request:Request)=>lensRoute(request,async(db,session)=>({run:await updateComparison(db,session,await lensBody(request) as UpdateComparisonInput)}));
