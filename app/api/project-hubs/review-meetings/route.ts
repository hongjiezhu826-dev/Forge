import {listReviewMeetings,saveReviewMeeting,deleteReviewMeeting} from '../../../../db/projectReviewMeetings';
import {readBoundedJson} from '../../../../lib/server/readBoundedJson';
import {expectedHttpError} from '../../../../lib/server/httpErrors';
import {stakeholderRoute,stakeholderParam,stakeholderAction} from '../stakeholderRoute';
export const runtime='edge';
/** Minutes and todo lists need more room than the shared 16KB stakeholder body allows. */
async function reviewMeetingBody(request:Request){
  const value=await readBoundedJson(request,48_000);
  if(!value||typeof value!=='object'||Array.isArray(value))throw expectedHttpError('invalid_request');
  return value as Record<string,unknown>;
}
export async function GET(request:Request){return stakeholderRoute(request,(db,actor)=>listReviewMeetings(db,actor,{projectId:stakeholderParam(request,'projectId')}));}
export async function POST(request:Request){return stakeholderRoute(request,async(db,actor)=>saveReviewMeeting(db,actor,await reviewMeetingBody(request)),201);}
export async function PATCH(request:Request){return stakeholderRoute(request,async(db,actor)=>deleteReviewMeeting(db,actor,stakeholderAction(await reviewMeetingBody(request),['delete'])));}
