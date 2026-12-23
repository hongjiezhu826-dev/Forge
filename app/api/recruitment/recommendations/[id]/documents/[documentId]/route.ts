import { env } from 'cloudflare:workers';
import { NextRequest, NextResponse } from 'next/server';
import { getAuthenticatedUserFromRequest, unauthorizedResponse } from '../../../../../../auth/singleUserAuth';
import { requireTenantScope } from '../../../../../../auth/accountGroupContext';
import { getRecommendationDocument } from '../../../../../../../db/recruitment/recommendations';
import { buildFileResponseHeaders, inspectFile, normalizeFilename } from '../../../../../../../lib/server/filePolicy';
import { errorResponse, expectedHttpError } from '../../../../../../../lib/server/httpErrors';
export const runtime='edge';
export async function GET(request:NextRequest,context:{params:Promise<{id:string;documentId:string}>}){
 const session=await getAuthenticatedUserFromRequest(request);if(!session)return unauthorizedResponse(request);
 try{
  const {id,documentId}=await context.params,scope=requireTenantScope(session),document=await getRecommendationDocument(env.DB,scope,id,documentId);
  const bucket=(env as {FILES?:R2Bucket}).FILES;if(!bucket)throw expectedHttpError('state_conflict');
  const prefix=await bucket.get(document.object_key,{range:{offset:0,length:4096}});if(!prefix)throw expectedHttpError('resource_not_found');
  const filename=normalizeFilename(document.original_name),inspection=inspectFile({filename,bytes:new Uint8Array(await prefix.arrayBuffer()),profile:'recruitment',size:prefix.size});
  const object=await bucket.get(document.object_key);if(!object)throw expectedHttpError('resource_not_found');
  await getRecommendationDocument(env.DB,scope,id,documentId);
  return new NextResponse(object.body,{headers:buildFileResponseHeaders({filename,inspection,previewRequested:request.nextUrl.searchParams.get('preview')==='1',contentLength:object.size})});
 }catch(error){return errorResponse({request,route:'/api/recruitment/recommendations/documents',error,fallbackCode:'RECOMMENDATION_DOCUMENT_FAILED',fallbackMessage:'简历原件不存在或当前账号无权查看。'});}
}
