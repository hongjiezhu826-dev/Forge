import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUserFromRequest, unauthorizedResponse } from "../../../auth/singleUserAuth";
import { listGlobalAttachmentsForGovernance } from "../../../../db/operationFiles";
import { deleteOperationFile, downloadOperationFile } from "../../../../lib/server/operationFileDelivery";
import { errorResponse } from "../../../../lib/server/httpErrors";

export const runtime = "edge";
async function fileRequest(request: NextRequest, remove: boolean) {
  try {
    const session = await getAuthenticatedUserFromRequest(request);
    if (!session) return unauthorizedResponse(request);
    if (remove) return await deleteOperationFile(request, session, true);
    const id = request.nextUrl.searchParams.get("id")?.trim() ?? "";
    if (id) return await downloadOperationFile(request, session, true);
    return NextResponse.json({ attachments: await listGlobalAttachmentsForGovernance(session) },
      { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) { return errorResponse({ request, route: "/api/admin/files", error,
    fallbackCode: "ATTACHMENT_GOVERNANCE_FAILED", fallbackMessage: "附件治理操作失败，请稍后重试。" }); }
}
export async function GET(request: NextRequest) { return fileRequest(request, false); }
export async function DELETE(request: NextRequest) { return fileRequest(request, true); }
