import {env} from "cloudflare:workers";
import {NextRequest, NextResponse} from "next/server";
import {getAuthenticatedUserFromRequest, unauthorizedResponse} from "../../../auth/singleUserAuth";
import {readAnalysisHistory} from "../../../../db/recruitment/analysisHistory";
import {errorResponse} from "../../../../lib/server/httpErrors";

export async function GET(request:NextRequest) {
  const session = await getAuthenticatedUserFromRequest(request);
  if (!session) return unauthorizedResponse(request);
  try {
    return NextResponse.json(await readAnalysisHistory(env.DB,session,request.nextUrl.searchParams),{headers:{"Cache-Control":"private, no-store"}});
  } catch (error) {
    return errorResponse({request,route:"/api/recruitment/analysis-history",error,fallbackCode:"ANALYSIS_HISTORY_FAILED",fallbackMessage:"无法读取分析历史，请重试。"});
  }
}
