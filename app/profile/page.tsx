import type { Metadata } from "next";
import Link from "next/link";
import { Bot, CalendarDays } from "lucide-react";
import { canMonitorHrBot } from "../../features/hrBotMonitoring/contracts";

import { resolveAccessManifest } from "../auth/accessManifest";
import { LogoutButton } from "../auth/LogoutButton";
import { hasCapability } from "../auth/capabilities";
import { requireSingleUser } from "../auth/singleUserAuth";
import { ButtonLink } from "../components/ui/Button";
import { BreadcrumbSeparator, PageShell } from "../components/ui/PageShell";
import { ProfileWorkspace } from "./ProfileWorkspace";
import "./profile.css";

export const dynamic = "force-dynamic";

const title = "个人中心｜FORGE HR OS";
const description = "管理个人资料、账号安全与有权限的账号治理。";

export const metadata: Metadata = {
  title,
  description,
  openGraph: { title, description, images: [] },
  twitter: { title, description, images: [] },
};

export default async function ProfilePage() {
  const session = await requireSingleUser("/profile");
  const manifest = await resolveAccessManifest(session);
  const displayName = session.displayName || session.username;
  const role = session.displayRole ?? session.role;
  const canOpenHrBot = canMonitorHrBot(role) || hasCapability(role, "hrBot.leaveBalance.manage");
  const homeHref = manifest.capabilities.operations.canView ? "/today" : manifest.capabilities.recruitment.canView ? "/recruitment" : "/profile";
  const homeLabel = manifest.capabilities.operations.canView ? "返回今日工作" : "返回招聘管理";

  return (
    <PageShell
      actions={<>
        {canOpenHrBot && <ButtonLink href="/profile/hr-bot" icon={<Bot size={17} />} variant="secondary">HR 问答日志</ButtonLink>}
        {homeHref !== "/profile" && <ButtonLink href={homeHref} icon={<CalendarDays size={17} strokeWidth={1.8} />} variant="secondary">{homeLabel}</ButtonLink>}
        <LogoutButton />
      </>}
      breadcrumbs={<><Link href={homeHref}>工作台</Link><BreadcrumbSeparator /><span aria-current="page">个人中心</span></>}
      className="people-page personal-center-shell"
      density="comfortable"
      title="个人中心"
    >
      <ProfileWorkspace
        hasAvatar={Boolean(session.avatarKey)}
        initialDisplayName={displayName}
        items={[]}
        role={session.role}
        showKnowledge={false}
        username={session.username}
      />
    </PageShell>
  );
}
