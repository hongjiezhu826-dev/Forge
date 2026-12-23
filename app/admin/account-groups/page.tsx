import { redirect } from "next/navigation";
import { legacyBusinessQuery, type BusinessSearchParams } from "../../login/returnTo";
export const dynamic = "force-dynamic";
export default async function AccountGroupsPage({ searchParams }: { searchParams: Promise<BusinessSearchParams> } = { searchParams: Promise.resolve({}) }) {
  const params = legacyBusinessQuery(await searchParams);
  redirect(`/admin/users${params.size ? `?${params.toString()}` : ""}`);
}
