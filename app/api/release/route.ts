import { createReleaseResponse } from "../../release/releaseIdentity";

export const runtime = "edge";

export function GET() {
  return createReleaseResponse();
}
