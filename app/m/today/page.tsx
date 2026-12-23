import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { resolveAccessManifest } from "../../auth/accessManifest";
import { requireSingleUser } from "../../auth/singleUserAuth";
import { MobileTodayClient } from "./MobileTodayClient";
import { readMobileWork } from "./workData";
import { readWorkRoute, workHref } from "./workRoute";
import "./mobile-today.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "今日工作｜FORGE 移动工作台" };

export default async function MobileTodayPage({ searchParams }: { searchParams?: Promise<Record<string, string>> } = {}) {
  const route = readWorkRoute(new URLSearchParams(await searchParams));
  const session = await requireSingleUser(workHref(route));
  const manifest = await resolveAccessManifest(session);
  if (!manifest.capabilities.operations.canView && manifest.capabilities.recruitment.canView) {
    redirect("/m/recruitment");
  }
  return <MobileTodayClient key={JSON.stringify([session.userId, session.accountGroup?.accountGroupId])} data={await readMobileWork(session, manifest)} initialRoute={route} />;
}
