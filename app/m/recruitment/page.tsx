import type { Metadata } from "next";
import { requireSingleUser } from "../../auth/singleUserAuth";
import { resolveAccessManifest } from "../../auth/accessManifest";
import { MobileRecruitmentClient } from "./MobileRecruitmentClient";
import { mobileRecruitmentAccess, recruitmentRoute } from "./recruitmentRoute";
import "./mobile-recruitment.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "招聘｜FORGE 移动工作台" };

export default async function MobileRecruitmentPage({
  searchParams,
}: { searchParams?: Promise<Record<string, string | string[] | undefined>> } = {}) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(await searchParams ?? {})) if (typeof value === "string") query.set(key, value);
  const session = await requireSingleUser("/m/recruitment" + (query.size ? "?" + query : ""));
  const manifest = await resolveAccessManifest(session);
  const access = mobileRecruitmentAccess(manifest, session.role);
  const initialRoute = recruitmentRoute(query);
  if (!query.size && access.allowed.length === 1) initialRoute.tab = access.allowed[0];
  const personalAccess = manifest.scopeSummary.includes("recruitment:assigned-work") ? "assignment" : undefined;
  return <MobileRecruitmentClient {...access} personalAccess={personalAccess} initialRoute={initialRoute} />;
}
