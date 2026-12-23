import Link from "next/link";
import type { ReactNode } from "react";
import { BreadcrumbSeparator, PageShell, type PageShellProps } from "../components/ui/PageShell";
import "./talent-center.css";

const moduleTitles = {
  qualification: "任职资格",
  talent: "人才地图",
  assessment: "人才测评",
  probation: "试用期管理",
} as const;

type TalentPageShellProps = Omit<PageShellProps, "title" | "eyebrow"> & {
  module: keyof typeof moduleTitles;
  title?: string;
};

export function TalentBreadcrumbs({ children, parent }: { children: ReactNode; parent?: ReactNode }) {
  return <>
    <Link href="/today">工作台</Link><BreadcrumbSeparator />
    <Link href="/talent-development">人才发展中心</Link>
    {parent ? <span className="td-breadcrumb-detail">
      <BreadcrumbSeparator />{parent}<BreadcrumbSeparator /><span aria-current="page">{children}</span>
    </span> : <><BreadcrumbSeparator />{children}</>}
  </>;
}

export function TalentPageShell({ module, className, title, breadcrumbs, ...props }: TalentPageShellProps) {
  const moduleTitle = moduleTitles[module];
  return <PageShell
    {...props}
    breadcrumbs={breadcrumbs ?? <TalentBreadcrumbs><span aria-current="page">{moduleTitle}</span></TalentBreadcrumbs>}
    className={["td-workspace", className].filter(Boolean).join(" ")}
    title={title ?? moduleTitle}
  />;
}
