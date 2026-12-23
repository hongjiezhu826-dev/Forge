import { NextRequest, NextResponse } from "next/server";

import { getAuthenticatedUserFromRequest, unauthorizedResponse } from "../../../auth/singleUserAuth";
import {
  archiveQualificationReviewCase,
  attachQualificationPreReview,
  attachQualificationProbationEvidence,
  cancelQualificationReviewCase,
  createQualificationReviewCase,
  decideQualificationReviewCase,
  dispatchQualificationReviewCase,
  exportQualificationReviewCsv,
  listQualificationReviewWorkflow,
  listQualificationLaunchEvidence,
  overrideQualificationPreReview,
  recommendQualificationReviewCase,
  returnRecommendedQualificationReviewCase,
  saveQualificationReviewAssignment,
  submitQualificationReviewAssignment,
  upsertQualificationReviewerPoolMember,
} from "../../../../db/qualificationReviewWorkflow";
import { qualificationReviewError } from "../../../../db/qualificationReview/errors";
import { buildFileResponseHeaders, inspectFile } from "../../../../lib/server/filePolicy";
import { hasQualificationOwnerAuthority } from "../../../qualification/accessPolicy";
import { errorResponse, expectedErrorResponse } from "../../../../lib/server/httpErrors";

export const runtime = "edge";

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function jsonError(request: NextRequest, error: unknown) {
  return errorResponse({ request, route: "/api/qualification/review-workflow", error, fallbackCode: "QUALIFICATION_REVIEW_FAILED", fallbackMessage: "任职资格评审操作失败，请稍后重试。" });
}

export async function GET(request: NextRequest) {
  const session = await getAuthenticatedUserFromRequest(request);
  if (!session) return unauthorizedResponse();
  try {
    if (request.nextUrl.searchParams.has("launchEvidence")) {
      const evidence = await listQualificationLaunchEvidence(session,Object.fromEntries(request.nextUrl.searchParams));
      return NextResponse.json({evidence},{headers:{"Cache-Control":"private, no-store"}});
    }
    const exportCaseId = request.nextUrl.searchParams.get("export");
    if (exportCaseId) {
      const result = await exportQualificationReviewCsv(session, exportCaseId);
      const bytes = new TextEncoder().encode(result.csv);
      const inspection = inspectFile({
        filename: result.filename,
        bytes: bytes.slice(0, 4096),
        profile: "generated-export",
        size: bytes.byteLength,
      });
      return new NextResponse(bytes, {
        headers: buildFileResponseHeaders({
          filename: result.filename,
          inspection,
          previewRequested: false,
          contentLength: bytes.byteLength,
        }),
      });
    }
    const workflow = await listQualificationReviewWorkflow(session);
    if (request.nextUrl.searchParams.get("summary") === "1") {
      const pending = workflow.cases.filter(item => !["completed", "rejected", "cancelled"].includes(item.status));
      return NextResponse.json({
        people: new Set(pending.map(item => item.qualificationEmployeeId)).size,
        cases: pending.length,
      }, { headers: { "Cache-Control": "private, no-store" } });
    }
    return NextResponse.json({ workflow }, {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    return jsonError(request, error);
  }
}

export async function POST(request: NextRequest) {
  const session = await getAuthenticatedUserFromRequest(request);
  if (!session) return unauthorizedResponse();
  if (session.role !== "department_manager" && !hasQualificationOwnerAuthority(session.role)) {
    return expectedErrorResponse({ request, route: "/api/qualification/review-workflow", kind: "access_denied" });
  }
  const body = record(await request.json().catch(() => null));
  try {
    let workflow;
    switch (body.action) {
      case "pool_upsert":
        workflow = await upsertQualificationReviewerPoolMember(session, body);
        break;
      case "create_case":
        workflow = await createQualificationReviewCase(session, body);
        break;
      case "attach_ai_pre_review":
        workflow = await attachQualificationPreReview(session, body);
        break;
      case "attach_probation_evidence":
        workflow=await attachQualificationProbationEvidence(session,body);
        break;
      case "override_ai_pre_review":
        workflow = await overrideQualificationPreReview(session, body);
        break;
      case "dispatch":
        workflow = await dispatchQualificationReviewCase(session, body);
        break;
      case "save_assignment":
        workflow = await saveQualificationReviewAssignment(session, body);
        break;
      case "submit_assignment":
        workflow = await submitQualificationReviewAssignment(session, body);
        break;
      case "recommend":
        workflow = await recommendQualificationReviewCase(session, body);
        break;
      case "return_from_recommended":
        workflow = await returnRecommendedQualificationReviewCase(session, body);
        break;
      case "decide":
        workflow = await decideQualificationReviewCase(session, body);
        break;
      default:
        throw qualificationReviewError("不支持的任职资格评审操作。", 400);
    }
    return NextResponse.json({ workflow }, {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    return jsonError(request, error);
  }
}

export async function DELETE(request: NextRequest) {
  const session = await getAuthenticatedUserFromRequest(request);
  if (!session) return unauthorizedResponse();
  if (session.role !== "department_manager" && !hasQualificationOwnerAuthority(session.role)) {
    return expectedErrorResponse({ request, route: "/api/qualification/review-workflow", kind: "access_denied" });
  }
  const body = record(await request.json().catch(() => null));
  try {
    return NextResponse.json({
      workflow: body.operation === "archive"
        ? await archiveQualificationReviewCase(session, body)
        : await cancelQualificationReviewCase(session, body),
    }, {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    return jsonError(request, error);
  }
}
