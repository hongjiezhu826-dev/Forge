import type { ReactNode } from "react";
import { ToneBreadcrumb } from "../../../vendor/tone/ui/breadcrumb";
import { TonePageHeader } from "../../../vendor/tone/ui/page-header";

export { ToneBreadcrumbSeparator as BreadcrumbSeparator } from "../../../vendor/tone/ui/breadcrumb";

export type PageShellProps = {
  actions?: ReactNode;
  breadcrumbs?: ReactNode;
  children: ReactNode;
  className?: string;
  density?: "compact" | "comfortable";
  description?: ReactNode;
  empty?: ReactNode | boolean;
  error?: ReactNode | boolean;
  eyebrow?: ReactNode;
  loading?: ReactNode | boolean;
  staleData?: ReactNode | boolean;
  tabs?: ReactNode;
  title: ReactNode;
};

function stateNode(value: ReactNode | boolean | undefined, fallback: ReactNode) {
  return value === true ? fallback : value || null;
}

export function PageShell({
  actions,
  breadcrumbs,
  children,
  className,
  density = "compact",
  description,
  empty,
  error,
  eyebrow,
  loading,
  staleData,
  tabs,
  title,
}: PageShellProps) {
  const errorNode = stateNode(error, "工作区加载失败，请重试。");
  const loadingNode = stateNode(loading, "正在载入工作区…");
  const staleNode = stateNode(staleData, "当前显示缓存数据，请刷新确认。");
  const emptyNode = stateNode(empty, "当前范围内暂无记录。");
  const state = errorNode ? "error" : loadingNode ? "loading" : staleNode ? "stale" : emptyNode ? "empty" : "content";
  const content = errorNode || loadingNode || staleNode || emptyNode || children;
  return (
    <main className={["ui-page-shell", className].filter(Boolean).join(" ")} data-density={density}>
      {breadcrumbs && <ToneBreadcrumb aria-label="面包屑" className="ui-page-shell__breadcrumbs">{breadcrumbs}</ToneBreadcrumb>}
      <TonePageHeader
        className="ui-page-shell__header"
        headingClassName="ui-page-shell__heading"
        actionsClassName="ui-page-shell__actions"
        bordered={false}
        leading={eyebrow && <p className="ui-page-shell__eyebrow">{eyebrow}</p>}
        title={title}
        meta={description && <p className="ui-page-shell__description">{description}</p>}
        actions={actions}
      />
      {tabs && <div className="ui-page-shell__tabs">{tabs}</div>}
      <section className="ui-page-shell__state" data-page-state={state}>{content}</section>
    </main>
  );
}
