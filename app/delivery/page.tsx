import { redirect } from "next/navigation";

import { requireSingleUser } from "../auth/singleUserAuth";
import { legacyBusinessQuery, type BusinessSearchParams } from "../login/returnTo";

export const dynamic = "force-dynamic";

export default async function DeliveryPage({
  searchParams,
}: {
  searchParams: Promise<BusinessSearchParams>;
}) {
  const query = await searchParams;
  const params = legacyBusinessQuery(query);
  await requireSingleUser(`/delivery${params.size ? `?${params.toString()}` : ""}`);
  redirect(`/projects${params.size ? `?${params.toString()}` : ""}`);
}
