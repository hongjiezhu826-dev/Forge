import { env } from "cloudflare:workers";
import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUserFromRequest, unauthorizedResponse } from "../../../../auth/singleUserAuth";
import { requireTenantScope } from "../../../../auth/accountGroupContext";
import {
  getOnboardingHandoverContext,
  saveOnboardingHandoverDefaults,
  saveOnboardingHandoverDraft,
  sendOnboardingHandover,
  type HandoverUploadedFile,
} from "../../../../../db/recruitment/onboardingHandover";
import { errorResponse, expectedHttpError } from "../../../../../lib/server/httpErrors";

export const runtime = "edge";

const route = "/api/recruitment/offers/handover";
const noStore = { "Cache-Control": "private, no-store" };

async function readFilesFromForm(form: FormData, fieldName: string): Promise<HandoverUploadedFile[]> {
  const entries = form.getAll(fieldName);
  const files: HandoverUploadedFile[] = [];
  for (const entry of entries) {
    if (entry instanceof File && entry.size > 0) {
      files.push({
        filename: entry.name,
        bytes: new Uint8Array(await entry.arrayBuffer()),
      });
    }
  }
  return files;
}

export async function GET(request: NextRequest) {
  const session = await getAuthenticatedUserFromRequest(request);
  if (!session) return unauthorizedResponse();
  try {
    const applicationId = request.nextUrl.searchParams.get("applicationId") ?? "";
    const data = await getOnboardingHandoverContext(env.DB, requireTenantScope(session), applicationId);
    return NextResponse.json({ ok: true, data }, { headers: noStore });
  } catch (error) {
    return errorResponse({
      request,
      route,
      error,
      fallbackCode: "HANDOVER_READ_FAILED",
      fallbackMessage: "暂时无法读取入职交接清单，请稍后重试。",
    });
  }
}

export async function POST(request: NextRequest) {
  const session = await getAuthenticatedUserFromRequest(request);
  if (!session) return unauthorizedResponse();
  try {
    const scope = requireTenantScope(session);
    const contentType = request.headers.get("content-type") ?? "";
    let payload: Record<string, unknown> | null = null;
    let studyPlanFiles: HandoverUploadedFile[] = [];
    let adminFiles: HandoverUploadedFile[] = [];

    if (contentType.includes("multipart/form-data")) {
      const form = await request.formData();
      const rawPayload = form.get("payload");
      if (typeof rawPayload !== "string") throw expectedHttpError("invalid_request");
      const parsed: unknown = JSON.parse(rawPayload);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw expectedHttpError("invalid_request");
      }
      payload = parsed as Record<string, unknown>;
      studyPlanFiles = await readFilesFromForm(form, "studyPlanFiles");
      adminFiles = await readFilesFromForm(form, "adminFiles");
    } else {
      const body: unknown = await request.json().catch(() => null);
      if (!body || typeof body !== "object" || Array.isArray(body)) {
        throw expectedHttpError("invalid_request");
      }
      payload = body as Record<string, unknown>;
    }

    const action = String(payload.action ?? "");
    const applicationId = typeof payload.applicationId === "string" ? payload.applicationId : "";
    if (!applicationId) throw expectedHttpError("invalid_request");

    if (action === "save_defaults") {
      const defaults = await saveOnboardingHandoverDefaults(env.DB, scope, applicationId, payload.recipients);
      return NextResponse.json({ ok: true, data: { defaultRecipients: defaults } }, { headers: noStore });
    }
    if (action === "save_draft") {
      const saved = await saveOnboardingHandoverDraft(env.DB, scope, applicationId, payload.fields, payload.recipients);
      return NextResponse.json({ ok: true, data: saved }, { headers: noStore });
    }
    if (action === "send") {
      const recipientKeys = Array.isArray(payload.recipientKeys)
        ? payload.recipientKeys.filter((item): item is string => typeof item === "string")
        : [];
      const data = await sendOnboardingHandover(env.DB, scope, {
        applicationId,
        recipientKeys,
        fields: payload.fields,
        recipients: payload.recipients,
        saveAsDefaults: Boolean(payload.saveAsDefaults),
        attachmentsBySlot: {
          studyPlan: studyPlanFiles,
          adminFiles,
        },
      });
      return NextResponse.json({ ok: true, data }, { headers: noStore });
    }

    throw expectedHttpError("invalid_request");
  } catch (error) {
    return errorResponse({
      request,
      route,
      error,
      fallbackCode: "HANDOVER_ACTION_FAILED",
      fallbackMessage: "入职交接知会操作未完成，请核对信息后重试。",
    });
  }
}
