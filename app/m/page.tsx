import { redirect } from "next/navigation";
import { resolveAccessManifest } from "../auth/accessManifest";
import { requireSingleUser } from "../auth/singleUserAuth";

export const dynamic = "force-dynamic";

export default async function MobileIndexPage() {
  const session = await requireSingleUser("/m");
  const manifest = await resolveAccessManifest(session);
  if (!manifest.capabilities.operations.canView && manifest.capabilities.recruitment.canView) {
    return redirect("/m/recruitment");
  }
  return redirect("/m/today");
}
