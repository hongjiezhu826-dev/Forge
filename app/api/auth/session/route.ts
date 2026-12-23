import { NextRequest, NextResponse } from "next/server";

import {
  AUTH_COOKIE_NAME,
  verifySingleUserSessionToken,
} from "../../../auth/singleUserAuth";
import { resolveAccessManifest } from "../../../auth/accessManifest";
import { canUseQualificationReviews } from "../../../auth/qualificationFormalReview";

export const runtime = "edge";

export async function GET(request: NextRequest) {
  const session = await verifySingleUserSessionToken(
    request.cookies.get(AUTH_COOKIE_NAME)?.value,
  );
  const manifest = session ? await resolveAccessManifest(session) : null;
  if (session && manifest?.capabilities.qualification?.canView) {
    manifest.qualificationFormalReview = await canUseQualificationReviews(session).catch(() => false);
  }
  return NextResponse.json(
    session
      ? {
          authenticated: true,
          username: session.username,
          displayName: session.displayName,
          role: session.role,
          platformRole: session.platformRole ?? "standard",
          accountGroup: session.accountGroup ? {
            id: session.accountGroup.accountGroupId, name: session.accountGroup.accountGroupName,
            code: session.accountGroup.accountGroupCode,
          } : null,
          manifest,
        }
      : { authenticated: false },
    { headers: { "Cache-Control": "no-store" } },
  );
}
