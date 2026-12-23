import { env } from "cloudflare:workers";
import { NextRequest } from "next/server";

import { getAuthenticatedUserFromRequest, unauthorizedResponse } from "../../../auth/singleUserAuth";
import { getRecruitmentMailFile } from "../../../../db/recruitmentMail";
import {
  buildFileResponseHeaders,
  inspectFile,
  normalizeFilename,
} from "../../../../lib/server/filePolicy";
import { errorResponse } from "../../../../lib/server/httpErrors";

export const runtime = "edge";

export async function GET(request: NextRequest) {
  const session = await getAuthenticatedUserFromRequest(request);
  if (!session) return unauthorizedResponse(request);
  if (session.role === "visitor") return new Response("访客不能读取候选人简历。", { status: 403 });
  const id = request.nextUrl.searchParams.get("id")?.trim() || "";
  const row = id ? await getRecruitmentMailFile(id, session.username, session.accountGroup) : null;
  if (!row) return new Response("没有找到简历原件。", { status: 404 });
  const bucket = (env as { FILES?: R2Bucket }).FILES;
  if (!bucket) return new Response("简历原件暂时不可用。", { status: 404 });
  const filename = normalizeFilename(row.file_name);
  const prefixObject = await bucket.get(row.object_key, {
    range: { offset: 0, length: 4096 },
  });
  if (!prefixObject) return new Response("没有找到简历原件。", { status: 404 });
  let inspection: ReturnType<typeof inspectFile>;
  try {
    inspection = inspectFile({
      filename,
      bytes: new Uint8Array(await prefixObject.arrayBuffer()),
      profile: "resume",
      size: prefixObject.size,
    });
  } catch (error) {
    return errorResponse({
      request,
      route: "/api/recruitment-mail/file",
      error,
      fallbackCode: "RESUME_INSPECTION_FAILED",
      fallbackMessage: "简历原件校验失败。",
    });
  }
  const current = await getRecruitmentMailFile(id, session.username, session.accountGroup);
  if (!current || current.object_key !== row.object_key) return new Response("简历权限或原件已变化。", { status: 404 });
  const object = await bucket.get(row.object_key);
  if (!object) return new Response("没有找到简历原件。", { status: 404 });
  return new Response(object.body, {
    headers: buildFileResponseHeaders({
      filename,
      inspection,
      previewRequested: false,
      contentLength: object.size,
    }),
  });
}
