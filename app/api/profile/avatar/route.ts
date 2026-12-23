import { canReadAccountAvatar, withAccountAvatarFileIo } from "../../../../db/accountGroupDeletion/fileIo";
import { env } from "cloudflare:workers";
import { NextRequest, NextResponse } from "next/server";

import {
  getAuthenticatedUserFromRequest,
  getActiveUserAccount,
  unauthorizedResponse,
  updateUserAvatar,
} from "../../../auth/singleUserAuth";
import { enqueueFileCompensation } from "../../../../db/fileCompensations";
import {
  buildFileResponseHeaders,
  inspectFile,
  normalizeFilename,
} from "../../../../lib/server/filePolicy";
import { persistStoredFile } from "../../../../lib/server/fileStorage";
import { errorResponse } from "../../../../lib/server/httpErrors";

export const runtime = "edge";

const MAX_AVATAR_BYTES = 2 * 1024 * 1024;

function ownedAvatarKey(key: string, userId: string) {
  return key.startsWith(`profiles/${userId}/avatar-`);
}

export async function GET(request: NextRequest) {
  const session = await getAuthenticatedUserFromRequest(request);
  if (!session) return unauthorizedResponse(request);
  const requestedUsername = request.nextUrl.searchParams.get("username")?.trim() ?? "";
  let avatarKey = session.avatarKey;
  let avatarOwnerId = session.userId;
  if (
    requestedUsername &&
    requestedUsername.toLowerCase() !== session.username.toLowerCase()
  ) {
    const account = await getActiveUserAccount(requestedUsername);
    avatarKey = account?.avatarKey ?? "";
    avatarOwnerId = account?.userId ?? "";
  }
  if (!avatarKey || !avatarOwnerId || !ownedAvatarKey(avatarKey, avatarOwnerId)) {
    return new Response(null, { status: 404 });
  }
  const database = (env as { DB?: D1Database }).DB;
  if (!database || !await canReadAccountAvatar(database, avatarOwnerId)) return new Response(null, { status: 404 });
  const bucket = (env as { FILES?: R2Bucket }).FILES;
  if (!bucket) return new Response(null, { status: 404 });
  const filename = normalizeFilename(avatarKey.split("/").at(-1) ?? "avatar");
  const prefixObject = await bucket.get(avatarKey, {
    range: { offset: 0, length: 4096 },
  });
  if (!prefixObject) return new Response(null, { status: 404 });
  let inspection: ReturnType<typeof inspectFile>;
  try {
    inspection = inspectFile({
      filename,
      bytes: new Uint8Array(await prefixObject.arrayBuffer()),
      profile: "avatar",
      size: prefixObject.size,
    });
    if (!inspection.inlineEligible || inspection.reason !== "safe-image") {
      throw new Error("avatar_not_inline_safe");
    }
  } catch (error) {
    return errorResponse({
      request,
      route: "/api/profile/avatar",
      error,
      fallbackCode: "AVATAR_INSPECTION_FAILED",
      fallbackMessage: "头像文件校验失败。",
    });
  }
  const object = await bucket.get(avatarKey);
  if (!object) return new Response(null, { status: 404 });
  // Storage awaits must not carry a revoked request or a frozen ordinary identity into the response.
  const currentSession = await getAuthenticatedUserFromRequest(request);
  if (!currentSession || currentSession.userId !== session.userId) return unauthorizedResponse(request);
  if (!await canReadAccountAvatar(database, avatarOwnerId)) return new Response(null, { status: 404 });
  return new Response(object.body, {
    headers: buildFileResponseHeaders({
      filename,
      inspection,
      previewRequested: true,
      contentLength: object.size,
    }),
  });
}

export async function POST(request: NextRequest) {
  const session = await getAuthenticatedUserFromRequest(request);
  if (!session) return unauthorizedResponse(request);
  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json(
      { code: "INVALID_FORM", error: "无法读取头像文件。" },
      { status: 400 },
    );
  }
  const file = formData.get("avatar");
  if (!(file instanceof File)) {
    return NextResponse.json(
      { code: "INVALID_AVATAR", error: "请选择JPG、PNG或WebP图片。" },
      { status: 400 },
    );
  }
  if (!file.size) {
    return NextResponse.json(
      { code: "INVALID_AVATAR", error: "请选择内容有效的JPG、PNG或WebP图片。" },
      { status: 400 },
    );
  }
  if (file.size > MAX_AVATAR_BYTES) {
    return NextResponse.json(
      { code: "AVATAR_TOO_LARGE", error: "头像不能超过2MB。" },
      { status: 413 },
    );
  }
  const bucket = (env as { FILES?: R2Bucket }).FILES;
  if (!bucket) {
    return NextResponse.json(
      { code: "AVATAR_STORAGE_UNAVAILABLE", error: "头像存储暂时不可用。" },
      { status: 503 },
    );
  }
  const filename = normalizeFilename(file.name);
  const buffer = await file.arrayBuffer();
  let inspection: ReturnType<typeof inspectFile>;
  try {
    inspection = inspectFile({
      filename,
      bytes: new Uint8Array(buffer.slice(0, 4096)),
      profile: "avatar",
      size: file.size,
    });
  } catch (error) {
    return errorResponse({
      request,
      route: "/api/profile/avatar",
      error,
      fallbackCode: "INVALID_AVATAR",
      fallbackMessage: "请选择内容有效的JPG、PNG或WebP图片。",
    });
  }
  const key = `profiles/${session.userId}/avatar-${crypto.randomUUID()}.${inspection.extension}`;
  const previousKey = session.avatarKey;
  try {
    await withAccountAvatarFileIo((env as { DB: D1Database }).DB, { userId: session.userId, username: session.username, tokenVersion: session.tokenVersion }, key, () => bucket.put(key, buffer, {
      httpMetadata: { contentType: inspection.contentType },
      customMetadata: { username: session.username },
    }));
    const stored = await persistStoredFile({
      bucket,
      objectKey: key,
      domain: "avatar",
      persist: async () => {
        const profile = await updateUserAvatar({
          userId: session.userId,
          username: session.username,
          avatarKey: key,
          expectedAvatarKey: previousKey,
        });
        if (!profile || profile.avatarKey !== key) throw new Error("profile_unavailable");
        return profile;
      },
      enqueueCompensation: enqueueFileCompensation,
    });
    let warning: string | undefined = stored.warning;
    if (previousKey && previousKey !== key && ownedAvatarKey(previousKey, session.userId)) {
      try {
        await bucket.delete(previousKey);
      } catch {
        try {
          await enqueueFileCompensation({
            kind: "delete-unregistered-object",
            objectKey: previousKey,
            domain: "avatar",
            reasonCode: "avatar_previous_object_cleanup_failed",
          });
          warning ??= "previous_avatar_cleanup_pending";
        } catch {
          warning ??= "previous_avatar_cleanup_unavailable";
        }
      }
    }
    return NextResponse.json(
      { ok: true, hasAvatar: true, warning },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    return errorResponse({
      request,
      route: "/api/profile/avatar",
      error,
      fallbackCode: "PROFILE_UNAVAILABLE",
      fallbackMessage: "头像暂时无法保存。",
    });
  }
}
