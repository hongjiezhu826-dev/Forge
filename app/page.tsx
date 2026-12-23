import { redirect } from "next/navigation";
import { resolveAccessManifest } from "./auth/accessManifest";
import { requireSingleUser } from "./auth/singleUserAuth";
import { legacyBusinessQuery, type BusinessSearchParams } from "./login/returnTo";
export const dynamic = "force-dynamic";
export default async function Home({ searchParams }: { searchParams: Promise<BusinessSearchParams> } = { searchParams: Promise.resolve({}) }) {
  const params = legacyBusinessQuery(await searchParams);
  const suffix = params.size ? `?${params.toString()}` : "";
  const session = await requireSingleUser(`/${suffix}`);
  const manifest = await resolveAccessManifest(session);
  if (!manifest.capabilities.operations.canView && manifest.capabilities.recruitment.canView) {
    return redirect(`/recruitment${suffix}`);
  }
  return redirect(`/today${suffix}`);
}
