import Link from "next/link";
import { Activity, Library, ShieldCheck, Upload } from "lucide-react";

import { resolveAccessManifest } from "../auth/accessManifest";
import { hasOwnerPermissions, requireSingleUser } from "../auth/singleUserAuth";
import { PermissionState, ReadOnlyState } from "../components/access/AccessState";
import { ActionBar } from "../components/ui/ActionBar";
import { ButtonLink } from "../components/ui/Button";
import { EmptyState } from "../components/ui/EmptyState";
import { InlineNotice } from "../components/ui/InlineNotice";
import { BreadcrumbSeparator, PageShell } from "../components/ui/PageShell";
import { ReadableText } from "../components/ui/ReadableText";
import { SectionHeader } from "../components/ui/SectionHeader";
import { StatusTag } from "../components/ui/StatusTag";
import { Disclosure } from "../components/ui/Disclosure";
import { KnowledgeFocus } from "./KnowledgeFocus";
import { knowledgeRecordId, knowledgeReturnPath } from "./knowledgeNavigation";
import { listKnowledgeItemsForRole } from "../../db/knowledgeLibrary";
import {
  listKnowledgeCandidates,
} from "../../db/knowledgeFlywheel";
import {
  getKnowledgeImpact,
  type KnowledgeImpact,
} from "../../db/operatingMemory";
import { KnowledgeStatusButton } from "./KnowledgeStatusButton";
import {
  CandidateQueue,
  KnowledgeIntake,
} from "./KnowledgeFlywheel";
import "./knowledge.css";

export const dynamic = "force-dynamic";

export default async function KnowledgePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const session = await requireSingleUser("/knowledge");
  const access = (await resolveAccessManifest(session)).capabilities.knowledge;
  if (!access.canView) {
    return <PermissionState reason={access.reason} title="共享知识" />;
  }
  const [items, candidates] = await Promise.all([
    listKnowledgeItemsForRole(session.role, { accountGroup: session.accountGroup,
      includePaused: hasOwnerPermissions(session.role),
      username: session.username,
      scope: "shared",
    }),
    listKnowledgeCandidates({ accountGroup: session.accountGroup,
      role: session.role,
      username: session.username,
    }),
  ]);
  const impact = await getKnowledgeImpact(items.map((item) => item.id), session);
  const backgrounds = items.filter((item) => item.kind === "background");
  const cases = items.filter((item) => item.kind === "case");
  const methods = items.filter((item) => item.kind === "method");
  const canManage = hasOwnerPermissions(session.role);
  const showSharedRequests = session.role !== "visitor" && !canManage;

  const workspace = (
    <PageShell
      actions={<>{hasOwnerPermissions(session.role) && <ButtonLink href="/knowledge/governance" icon={<ShieldCheck size={17} strokeWidth={1.8} />} variant="secondary">审核治理</ButtonLink>}{access.canCreate && <ButtonLink href="/my-knowledge" icon={<Upload size={17} strokeWidth={1.8} />} variant="secondary">我的资料</ButtonLink>}</>}
      breadcrumbs={<>
        <Link href="/today">工作台</Link>
        <BreadcrumbSeparator />
        <Link href="/knowledge-hub">知识中心</Link>
        <BreadcrumbSeparator />
        <span aria-current="page">共享知识</span>
      </>}
      density="compact"
      className="knowledge-route knowledge-shared-page"
      title="共享知识"
    >
      <div className="knowledge-route-stack">
        <KnowledgeFocus focus={typeof params.focus === "string" ? params.focus : ""} authorizedIds={items.map(item => item.id)} />
        <ActionBar label="共享知识快捷操作">
          <ButtonLink href={knowledgeReturnPath(params.returnTo)} icon={<Library size={17} strokeWidth={1.8} />} variant="secondary">返回资料目录</ButtonLink>
        </ActionBar>

        {session.role === "visitor" ? (
          <InlineNotice className="knowledge-empty" title="访客账号不会加载私人背景或历史案例">你仍然可以使用 FORGE 方法运行层，但回答只基于本轮输入。</InlineNotice>
        ) : (
          <>
            <KnowledgeSection
              index="03"
              title="背景库"
              description=""
              items={backgrounds}
              canManage={canManage}
              currentUsername={session.username}
              impact={impact}
            />
            <KnowledgeSection
              index="04"
              title="脱敏方法卡"
              description=""
              items={methods}
              canManage={canManage}
              currentUsername={session.username}
              impact={impact}
            />
            <KnowledgeSection
              index="05"
              title="案例库"
              description=""
              items={cases}
              canManage={canManage}
              currentUsername={session.username}
              impact={impact}
            />
          </>
        )}

        <Disclosure className="knowledge-network-section" label="版本、引用与项目影响">
          <SectionHeader index="02" title={<span className="knowledge-section-title"><Activity aria-hidden="true" size={24} strokeWidth={1.8} />版本、引用与项目影响</span>} />
          <div className="knowledge-network-summary">
            <dl>
              <div><dt>版本基线</dt><dd>{Object.values(impact).reduce((sum, item) => sum + item.revisionCount, 0)}</dd></div>
              <div><dt>项目引用</dt><dd>{Object.values(impact).reduce((sum, item) => sum + item.projectCount, 0)}</dd></div>
              <div><dt>复用事件</dt><dd>{Object.values(impact).reduce((sum, item) => sum + item.usageCount, 0)}</dd></div>
            </dl>
          </div>
        </Disclosure>

        {(access.canCreate || showSharedRequests) && (
          <div className="flywheel-stack">
            {access.canCreate && (
              <Disclosure label="上传共享资料">
                <KnowledgeIntake initialScope="shared" lockScope role={session.role} />
              </Disclosure>
            )}
            {showSharedRequests && <CandidateQueue candidates={candidates} role={session.role} />}
          </div>
        )}
      </div>
    </PageShell>
  );
  return access.state === "read-only"
    ? <ReadOnlyState reason={access.reason}>{workspace}</ReadOnlyState>
    : workspace;
}

function KnowledgeSection({
  index,
  title,
  description,
  items,
  canManage,
  currentUsername,
  impact,
}: {
  index: string;
  title: string;
  description: string;
  items: Awaited<ReturnType<typeof listKnowledgeItemsForRole>>;
  canManage: boolean;
  currentUsername: string;
  impact: Record<string, KnowledgeImpact>;
}) {
  return (
    <section className="knowledge-section">
      <SectionHeader actions={<StatusTag status="neutral">{String(items.length).padStart(2, "0")} 条</StatusTag>} index={index} title={title} description={description} />
      <div className="knowledge-grid">
        {items.length === 0 && (
          <EmptyState variant="empty" title={`${title}暂无条目`} description="共享申请通过审核后，资料会出现在这里。" />
        )}
        {items.map((item) => (
          <article
            className={`knowledge-card editorial-prose${item.status === "paused" ? " is-paused" : ""}`}
            key={item.id}
            id={knowledgeRecordId(item.id)} data-motion-detail-target="" data-motion-detail-key={`knowledge:${item.id}`}
            tabIndex={-1}
          >
            <header>
              <StatusTag status="neutral">{item.domain}</StatusTag>
              <StatusTag status={item.status === "approved" ? "success" : "draft"}>
                {item.evidenceGrade} · {item.status === "approved" ? "启用" : "暂停"}
              </StatusTag>
            </header>
            <h3 data-motion-title="">{item.title}</h3>
            <p>{item.summary}</p>
            <dl>
              <div>
                <dt>怎么用</dt>
                <dd><ReadableText text={item.reuse} /></dd>
              </div>
              <div>
                <dt>不能怎么用</dt>
                <dd><ReadableText text={item.boundary} /></dd>
              </div>
            </dl>
            <footer>
              <span>{item.domain}</span>
              <span>复核 {item.reviewDue}</span>
            </footer>
            <details className="knowledge-trace-detail">
              <summary>查看来源与影响</summary>
              <dl>
                <div><dt>关联与使用</dt><dd>{impact[item.id]?.relationCount || 0} 条关系 · {impact[item.id]?.projectCount || 0} 个项目 · {impact[item.id]?.usageCount || 0} 次调用</dd></div>
                <div><dt>复用结果</dt><dd>采用 {impact[item.id]?.adopted || 0} · 修改 {impact[item.id]?.modified || 0} · 拒绝 {impact[item.id]?.rejected || 0}</dd></div>
                <div><dt>最近调用</dt><dd>{impact[item.id]?.lastUsedAt ? new Date(impact[item.id].lastUsedAt).toLocaleDateString("zh-CN") : "尚未调用"}</dd></div>
                <div><dt>关联项目</dt><dd>{impact[item.id]?.projects?.length ? impact[item.id].projects.map((project, index) => <span key={project.id}>{index ? " · " : ""}<Link href={`/projects?id=${encodeURIComponent(project.id)}`}>{project.name}</Link></span>) : "尚未关联项目"}</dd></div>
              </dl>
            </details>
            {(canManage ||
              item.ownerUsername.toLowerCase() ===
                currentUsername.toLowerCase()) && (
              <KnowledgeStatusButton
                canDelete={canManage || item.visibility === "personal"}
                id={item.id}
                status={item.status}
              />
            )}
          </article>
        ))}
      </div>
    </section>
  );
}
