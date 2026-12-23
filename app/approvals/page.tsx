import { redirect } from "next/navigation";
import { requireSingleUser } from "../auth/singleUserAuth";

export const dynamic = "force-dynamic";

export default async function ApprovalsPage() {
  await requireSingleUser("/approvals");
  redirect("/inbox");
}
