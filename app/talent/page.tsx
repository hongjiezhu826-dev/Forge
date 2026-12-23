import { redirect } from "next/navigation";
import { legacyBusinessQuery, type BusinessSearchParams } from "../login/returnTo";

export default async function TalentPage({ searchParams }: { searchParams: Promise<BusinessSearchParams> } = { searchParams: Promise.resolve({}) }) {
  const params = legacyBusinessQuery(await searchParams);
  redirect(`/${params.size ? `?${params.toString()}` : ""}`);
}
