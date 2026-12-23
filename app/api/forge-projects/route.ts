import { NextRequest } from "next/server";

import {
  isAuthenticatedRequest,
  unauthorizedResponse,
} from "../../auth/singleUserAuth";

export const runtime = "edge";

function deviceLocalOnlyResponse() {
  return Response.json(
    {
      error: "公开版项目数据仅保存在访客当前使用的浏览器中。",
      code: "DEVICE_LOCAL_STORAGE_ONLY",
    },
    { status: 410 },
  );
}

export async function GET(request: NextRequest) {
  if (!(await isAuthenticatedRequest(request))) return unauthorizedResponse();
  return deviceLocalOnlyResponse();
}

export async function POST(request: NextRequest) {
  if (!(await isAuthenticatedRequest(request))) return unauthorizedResponse();
  return deviceLocalOnlyResponse();
}

export async function DELETE(request: NextRequest) {
  if (!(await isAuthenticatedRequest(request))) return unauthorizedResponse();
  return deviceLocalOnlyResponse();
}
