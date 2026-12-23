import Link from "next/link";
import { BookOpen, ChevronDown, FileSearch, ListFilter, ShieldCheck, X } from "lucide-react";

import { resolveAccessManifest } from "../auth/accessManifest";
import { hasOwnerPermissions, requireSingleUser } from "../auth/singleUserAuth";
import { PermissionState, ReadOnlyState } from "../components/access/AccessState";
import { Button, ButtonLink } from "../components/ui/Button";
import { Disclosure } from "../components/ui/Disclosure";
import { Field } from "../components/ui/Field";
import { EmptyState } from "../components/ui/EmptyState";
import { BreadcrumbSeparator, PageShell } from "../components/ui/PageShell";
import { SectionHeader } from "../components/ui/SectionHeader";
import { StatusTag } from "../components/ui/StatusTag";
import { TabLink, Tabs } from "../components/ui/Tabs";
import { listKnowledgeItemsForRole } from "../../db/knowledgeLibrary";
import { CatalogFilter } from "./CatalogFilter";
import { CatalogPagination } from "./CatalogPagination";
import { CatalogPreview } from "./CatalogPreview";
import { PersonalUploadDialog } from "./PersonalUploadDialog";
import "../knowledge/knowledge.css";
import "./knowledge-hub.css";

export const dynamic = "force-dynamic";

const kindLabels = { background: "背景资料", case: "案例", method: "方法工具" };
const evidenceLabels = {
  E1: "E1 · 一手或正式证据",
  E2: "E2 · 已核验项目材料",
  E3: "E3 · 经过整理的二次材料",
  E4: "E4 · 待核验线索",
} as const;

function displayTitle(title: string) {
  return title.replaceAll("归因闸门", "归因检查（避免把相关当因果）");
}

export default async function KnowledgeHubPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await requireSingleUser("/knowledge-hub");
  const access = (await resolveAccessManifest(session)).capabilities.knowledge;
  if (!access.canView) {
    return <PermissionState reason={access.reason} title="知识中心" />;
  }
  const params = await searchParams;
  const requestedScope = typeof params.scope === "string" ? params.scope : "all";
  const scope = requestedScope === "shared" || (requestedScope === "personal" && access.canCreate) ? requestedScope : "all";
  const query = typeof params.q === "string" ? params.q.trim().toLowerCase() : "";
  const grade = typeof params.grade === "string" && ["E1", "E2", "E3", "E4"].includes(params.grade) ? params.grade : "all";
  const kind = typeof params.kind === "string" && ["background", "case", "method"].includes(params.kind) ? params.kind : "all";
  const domain = typeof params.domain === "string" ? params.domain : "all";
  const review = typeof params.review === "string" && ["due", "current", "unscheduled"].includes(params.review) ? params.review : "all";
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Shanghai" }).format(new Date());
  const allItems = await listKnowledgeItemsForRole(session.role, { accountGroup: session.accountGroup,
    includePaused: true,
    username: session.username,
    scope: "all",
  });
  const domains = Array.from(new Set(allItems.map((item) => item.domain).filter(Boolean))).sort((left, right) => left.localeCompare(right, "zh-CN"));
  const items = allItems.filter((item) => {
    const inScope = scope === "personal" ? item.visibility === "personal" : scope === "shared" ? item.visibility !== "personal" : true;
    const matches = !query || [item.title, item.summary, item.domain, item.tags.join(" ")].join(" ").toLowerCase().includes(query);
    const matchesGrade = grade === "all" || item.evidenceGrade === grade;
    const matchesKind = kind === "all" || item.kind === kind;
    const matchesDomain = domain === "all" || item.domain === domain;
    const matchesReview = review === "all"
      || (review === "due" && Boolean(item.reviewDue && item.reviewDue <= today))
      || (review === "current" && Boolean(item.reviewDue && item.reviewDue > today))
      || (review === "unscheduled" && !item.reviewDue);
    return inScope && matches && matchesGrade && matchesKind && matchesDomain && matchesReview;
  });
  const personalCount = allItems.filter((item) => item.visibility === "personal").length;
  const sharedCount = allItems.length - personalCount;
  const scopeCount = scope === "personal" ? personalCount : scope === "shared" ? sharedCount : allItems.length;
  const scopeLabel = scope === "personal" ? "我的资料" : scope === "shared" ? "共享资料库" : "资料库";
  const catalogPageSize = 12;
  const catalogPageCount = Math.max(1, Math.ceil(items.length / catalogPageSize));
  const requestedPage = typeof params.page === "string" && /^\d+$/.test(params.page) ? Number.parseInt(params.page, 10) : 1;
  const catalogPage = Math.max(1, Math.min(requestedPage, catalogPageCount));
  const catalogItems = items.slice((catalogPage - 1) * catalogPageSize, catalogPage * catalogPageSize);
  const returnParams = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (typeof value === "string") returnParams.set(key, value);
  }
  const returnPath = `/knowledge-hub${returnParams.size ? `?${returnParams}` : ""}`;
  const clearPath = scope === "all" ? "/knowledge-hub" : `/knowledge-hub?scope=${scope}`;
  const extraFilterCount = [kind, grade, domain, review].filter(value => value !== "all").length;
  const filtered = Boolean(query || extraFilterCount);
  const reviewLabels = { current: "复核期内", due: "已到复核日", unscheduled: "未设复核日" };
  const activeFilters = [
    ["q", query],
    ["kind", kind !== "all" ? kindLabels[kind as keyof typeof kindLabels] : ""],
    ["grade", grade !== "all" ? grade : ""],
    ["domain", domain !== "all" ? domain : ""],
    ["review", review !== "all" ? reviewLabels[review as keyof typeof reviewLabels] : ""],
  ].filter(([, label]) => label);
  const emptyCatalog = !allItems.length && !filtered;
  const emptyScope = !scopeCount && !filtered;
  function scopePath(nextScope: "all" | "personal" | "shared") {
    const next = new URLSearchParams();
    for (const key of ["q", "grade", "kind", "domain", "review"]) {
      const value = returnParams.get(key);
      if (value) next.set(key, value);
    }
    if (nextScope !== "all") next.set("scope", nextScope);
    return next.size ? `/knowledge-hub?${next}` : "/knowledge-hub";
  }

  const workspace = (
    <PageShell
      actions={<>{hasOwnerPermissions(session.role) && <ButtonLink href="/knowledge/governance" icon={<ShieldCheck size={17} strokeWidth={1.8} />} variant="quiet">审核治理</ButtonLink>}{access.canCreate && !emptyScope && <PersonalUploadDialog />}</>}
      breadcrumbs={<>
        <Link href="/today">工作台</Link>
        <BreadcrumbSeparator />
        <span aria-current="page">知识中心</span>
      </>}
      density="compact"
      className="knowledge-route knowledge-hub-page"
      tabs={!emptyCatalog && <Tabs className="ui-tabs--underline" label="资料范围" value={scope}><TabLink href={scopePath("all")} icon={<BookOpen size={16} strokeWidth={1.8} />} value="all">全部 {allItems.length}</TabLink>{access.canCreate && <TabLink href={scopePath("personal")} icon={<FileSearch size={16} strokeWidth={1.8} />} value="personal">我的资料 {personalCount}</TabLink>}<TabLink href={scopePath("shared")} icon={<ShieldCheck size={16} strokeWidth={1.8} />} value="shared">共享资料 {sharedCount}</TabLink></Tabs>}
      title="知识中心"
    >
      <div className="knowledge-route-stack" data-motion-scope="knowledge-catalog">
        {!emptyCatalog && <form aria-label="筛选资料" action="/knowledge-hub" className="knowledge-filter-form">
          <input name="scope" type="hidden" value={scope} />
          <div className="knowledge-filter-quick">
          <Field className="knowledge-filter-query" label="关键词"><input key={query} defaultValue={query} name="q" placeholder="标题、领域、标签或摘要" /></Field>
          <Button actionId="knowledge-apply-filters" icon={<ListFilter size={16} />} type="submit">应用筛选</Button>
          {(query || extraFilterCount > 0) && <ButtonLink href={clearPath} variant="quiet">清除筛选</ButtonLink>}
          </div>
          {activeFilters.length > 0 && <div className="knowledge-filter-values" role="group" aria-label="当前筛选">
            {activeFilters.map(([name, label]) => {
              const next = new URLSearchParams(returnParams);
              next.delete(name);
              next.delete("page");
              return <ButtonLink key={name} href={next.size ? "/knowledge-hub?" + next : "/knowledge-hub"}
                aria-label={"移除筛选 " + label} variant="quiet" size="small">
                <span>{label}</span><X size={14} aria-hidden="true" />
              </ButtonLink>;
            })}
          </div>}
          <details className="knowledge-filter-extra">
          <summary><ChevronDown aria-hidden="true" size={15} />更多筛选{extraFilterCount > 0 && ` · 已选 ${extraFilterCount} 项`}</summary>
          <div>
          <CatalogFilter label="资料类型" name="kind" initialValue={kind} options={[{value:"all",label:"全部类型"}, ...Object.entries(kindLabels).map(([value,label]) => ({value,label}))]} />
          <CatalogFilter label="证据等级" name="grade" initialValue={grade} options={[{value:"all",label:"全部证据等级"}, ...Object.entries(evidenceLabels).map(([value,label]) => ({value,label}))]} />
          <CatalogFilter label="专业领域" name="domain" initialValue={domain} options={[{value:"all",label:"全部领域"}, ...domains.map(value => ({value,label:value}))]} />
          <CatalogFilter label="复核状态" name="review" initialValue={review} options={[{value:"all",label:"全部复核状态"}, {value:"due",label:"已到复核日"},{value:"current",label:"复核期内"},{value:"unscheduled",label:"未设复核日"}]} />
          </div>
          </details>
        </form>}

      <Disclosure motion="smooth" actionId="knowledge-evidence-guide" className="knowledge-grade-guide" label="证据等级说明">
        <div>{Object.values(evidenceLabels).map((label) => <p key={label}><b>{label.slice(0, 2)}</b><span>{label.slice(5)}</span></p>)}</div>
      </Disclosure>

      <section className="knowledge-catalog-section" data-motion-region="tab" data-motion-scope="knowledge-catalog-page">
        {!emptyCatalog && <SectionHeader actions={<span className="knowledge-result-count">{items.length} 条结果</span>} title="资料目录" />}

      <div data-motion-region="page">{items.length ? (
        <section className="knowledge-catalog" aria-label="资料目录">
          <div className="knowledge-columns" aria-hidden="true">
            <span>资料标题</span><span>范围</span><span>类型与领域</span><span>证据等级</span><span>复核日期</span><span>使用状态</span><span>操作</span>
          </div>
          {catalogItems.map((item) => {
            const personal = item.visibility === "personal";
            return (
              <article key={item.id} data-motion-detail-card="" data-motion-detail-key={`knowledge:${item.id}`}>
                <div className="knowledge-record-body">
                  <h3 data-motion-title="" title={displayTitle(item.title)}>{displayTitle(item.title)}</h3>
                  <p>{item.summary}</p>
                </div>
                <div className="knowledge-record-meta">
                  <StatusTag status={personal ? "neutral" : "info"}>{personal ? "仅自己" : "已共享"}</StatusTag>
                  <span className="knowledge-record-kind">{[kindLabels[item.kind], item.domain].filter(Boolean).join(" · ")}</span>
                  <span title={evidenceLabels[item.evidenceGrade]}>{item.evidenceGrade}</span>
                  {item.reviewDue ? <time dateTime={item.reviewDue} data-due={item.reviewDue <= today || undefined}>
                    {item.reviewDue}<small>{item.reviewDue <= today ? "已到复核日" : "复核期内"}</small>
                  </time> : <span>未设复核日</span>}
                  <span>{item.status === "paused" ? "已暂停" : item.reviewDue && item.reviewDue < today ? "待复核" : "可使用"}</span>
                </div>
                <CatalogPreview
                  title={displayTitle(item.title)}
                  summary={item.summary}
                  metadata={[kindLabels[item.kind], item.domain, evidenceLabels[item.evidenceGrade]].filter(Boolean).join(" · ")}
                  reuse={item.reuse}
                  boundary={item.boundary}
                  source={item.sourceRef}
                  tags={item.tags}
                  href={`${personal ? "/my-knowledge" : "/knowledge"}?focus=${encodeURIComponent(item.id)}&returnTo=${encodeURIComponent(returnPath)}`}
                />
              </article>
            );
          })}
        </section>
      ) : filtered ? (
        <EmptyState
          variant="filtered"
          title="没有找到匹配资料"
          action={<ButtonLink href={clearPath}>清除筛选</ButtonLink>}
        />
      ) : (
        <EmptyState
          variant="empty"
          title={emptyCatalog && access.canCreate ? "还没有可用资料" : `${scopeLabel}暂无资料`}
          action={!access.canCreate
            ? <ButtonLink href="/today">返回工作台</ButtonLink>
            : emptyCatalog ? <PersonalUploadDialog /> : scope === "shared"
              ? <ButtonLink href="/knowledge" variant="primary">前往上传共享资料</ButtonLink>
              : <ButtonLink href="/my-knowledge" variant="primary">前往上传个人资料</ButtonLink>}
        />
      )}
      </div>{items.length > catalogPageSize && (
        <CatalogPagination fields={[...returnParams].filter(([key])=>key!=="page")} page={catalogPage} pageCount={catalogPageCount} total={items.length} />
      )}
      </section>

      </div>
    </PageShell>
  );
  return access.state === "read-only"
    ? <ReadOnlyState reason={access.reason}>{workspace}</ReadOnlyState>
    : workspace;
}
