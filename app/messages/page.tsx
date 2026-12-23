import { hasOwnerPermissions } from "../auth/roles";
import Link from "next/link";

import { resolveAccessManifest } from "../auth/accessManifest";
import {
  type AuthenticatedUser,
  requireSingleUser,
} from "../auth/singleUserAuth";
import { listTenantUserDirectory } from "../../db/tenantDirectory";
import { listConversationThreads } from "../../db/messages";
import { listTenantProjectChoices } from "../../db/projectAuthorization";
import { BreadcrumbSeparator, PageShell } from "../components/ui/PageShell";
import { PermissionState } from "../components/access/AccessState";
import { MessagesWorkspace } from "./MessagesWorkspace";
import "./messages.css";
import "./message-governance.css";

export const dynamic = "force-dynamic";

async function initialThreadsWithin(session: AuthenticatedUser) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      listConversationThreads(session.username, session.accountGroup),
      new Promise<Awaited<ReturnType<typeof listConversationThreads>>>(
        (resolve) => {
          timer = setTimeout(() => resolve([]), 3_000);
        },
      ),
    ]);
  } catch {
    return [];
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export default async function MessagesPage() {
  const session = await requireSingleUser("/messages");
  const { recruitment, operations } = (await resolveAccessManifest(session)).capabilities;
  if (!operations.canView) {
    return <PermissionState reason={operations.reason} title="站内私信" />;
  }
  const [directory, initialThreads, projects] = await Promise.all([
    listTenantUserDirectory(session),
    initialThreadsWithin(session),
    listTenantProjectChoices(session),
  ]);
  const contacts = directory.filter(
    (user) =>
      user.username.toLowerCase() !== session.username.toLowerCase() &&
      (session.role !== "visitor" || hasOwnerPermissions(user.role)),
  );
  const visibleContactNames = new Set(contacts.map((user) => user.username.toLowerCase()));
  const visibleThreads = initialThreads.filter(
    (thread) =>
      visibleContactNames.has(thread.partnerUsername.toLowerCase()) &&
      (session.role !== "visitor" || thread.lastMessageType !== "recruitment_card"),
  );
  const unreadCounts = Object.fromEntries(
    visibleThreads
      .filter((thread) => thread.unreadCount > 0)
      .map((thread) => [
        thread.partnerUsername.toLowerCase(),
        thread.unreadCount,
      ]),
  );
  return (
    <PageShell
      density="compact"
      breadcrumbs={<><Link href="/today">工作台</Link><BreadcrumbSeparator /><span aria-current="page">站内私信</span></>}
      className="messages-shell"
      title="站内私信"
    >
      <MessagesWorkspace
        canUseRecruitmentCards={recruitment.canView}
        canCreateWorkItem={operations.canCreate}
        currentUser={{
          userId: session.userId,
          username: session.username,
          role: session.role,
          displayName: session.displayName,
          avatarKey: session.avatarKey,
        }}
        currentUsername={session.username}
        initialContacts={contacts}
        initialUnreadCounts={unreadCounts}
        initialThreads={visibleThreads}
        projects={projects
          .map((project) => ({
            id: project.id,
            name: project.name,
            accessRole: project.accessRole,
          }))}
      />
    </PageShell>
  );
}
