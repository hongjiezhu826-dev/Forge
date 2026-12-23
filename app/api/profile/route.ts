import { NextRequest, NextResponse } from "next/server";

import {
  getAuthenticatedUserFromRequest,
  unauthorizedResponse,
  updateUserProfile,
} from "../../auth/singleUserAuth";

export const runtime = "edge";

export async function GET(request: NextRequest) {
  const session = await getAuthenticatedUserFromRequest(request);
  if (!session) return unauthorizedResponse();
  return NextResponse.json(
    {
      profile: {
        username: session.username,
        displayName: session.displayName,
        role: session.role,
        hasAvatar: Boolean(session.avatarKey),
      },
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export async function PATCH(request: NextRequest) {
  const session = await getAuthenticatedUserFromRequest(request);
  if (!session) return unauthorizedResponse();
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { code: "INVALID_JSON", error: "无法读取个人资料。" },
      { status: 400 },
    );
  }
  const displayName =
    typeof body === "object" &&
    body !== null &&
    !Array.isArray(body) &&
    typeof (body as Record<string, unknown>).displayName === "string"
      ? String((body as Record<string, unknown>).displayName).trim()
      : "";
  if (displayName.length < 1 || displayName.length > 60) {
    return NextResponse.json(
      { code: "INVALID_DISPLAY_NAME", error: "昵称应为1—60个字符。" },
      { status: 400 },
    );
  }
  const profile = await updateUserProfile({
    username: session.username,
    displayName,
  });
  if (!profile) {
    return NextResponse.json(
      { code: "PROFILE_UNAVAILABLE", error: "个人资料暂时无法保存。" },
      { status: 503 },
    );
  }
  return NextResponse.json({
    profile: {
      username: profile.username,
      displayName: profile.displayName,
      role: profile.role,
      hasAvatar: Boolean(profile.avatarKey),
    },
  });
}
