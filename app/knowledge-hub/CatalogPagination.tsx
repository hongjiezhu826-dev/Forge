"use client";

import { useRouter } from "next/navigation";

import { Pagination } from "../components/ui/Pagination";
import { waitForNavigationCommit } from "../../lib/client/contentTransitions";

export function CatalogPagination({ page, pageCount, total, fields }: { page: number; pageCount: number; total: number; fields: [string,string][] }) {
  const router = useRouter();

  function goTo(next: number) {
    const params = new URLSearchParams(fields);
    if (next <= 1) params.delete("page");
    else params.set("page", String(next));
    const queryString = params.toString();
    const href = queryString ? `/knowledge-hub?${queryString}` : "/knowledge-hub";
    const committed = waitForNavigationCommit(href);
    router.push(href, { scroll: false });
    return committed;
  }

  return <Pagination label="资料目录分页" onPageChange={goTo} page={page} pageCount={pageCount} total={total} getForm={{action:"/knowledge-hub",fields}} />;
}
