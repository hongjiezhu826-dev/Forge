"use client";
import { useEffect, useState } from "react";
import { tenantFetch } from "../../lib/client/tenantFetch";
import type { InboxTask } from "../../lib/probation/tasks";
import { probationTaskLink } from "../../lib/probation/taskLink";
import { useAccessManifest } from "../auth/AccessManifestProvider";
import { Button, ButtonLink } from "../components/ui/Button";
import { CursorPagination } from "../components/ui/Pagination";
import { SectionHeader } from "../components/ui/SectionHeader";
import { ToneCard } from "../../vendor/tone/ui/card";
import styles from "./ProbationWorkItems.module.css";

type TaskPage = { tasks: InboxTask[]; hasMore: boolean };
export function ProbationWorkItems({ compact = false }: { compact?: boolean }) {
  const { manifest } = useAccessManifest();
  const enabled = manifest?.capabilities.probation?.canView === true;
  const [page, setPage] = useState(1);
  const [refresh, setRefresh] = useState(0);
  const [result, setResult] = useState<{
    page: number;
    data?: TaskPage;
    error?: string;
  }>();
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    const size = compact ? 3 : 12;
    async function load() {
      const response = await tenantFetch(
        "/api/probation/tasks?page=" + page + "&pageSize=" + size,
        { cache: "no-store", signal: controller.signal },
      );
      if (!response.ok) throw new Error("试用期待办暂时无法读取。");
      const data = (await response.json()) as TaskPage;
      if (!controller.signal.aborted) setResult({ page, data });
    }
    void load().catch(() => {
      if (!controller.signal.aborted)
        setResult({ page, error: "试用期待办暂时无法读取。" });
    });
    const onFocus = () => setRefresh((n) => n + 1);
    window.addEventListener("focus", onFocus);
    return () => {
      controller.abort();
      window.removeEventListener("focus", onFocus);
    };
  }, [enabled, compact, page, refresh]);

  if (!enabled || !result) return null;
  const current = result.page === page ? result : undefined;
  if (page === 1 && current?.data && !current.data.tasks.length) return null;
  const today = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
  return (
    <ToneCard
      className={styles.section}
      data-compact={compact || undefined}
      role="region"
      aria-label="试用期待办"
      id="probation-work"
    >
      <SectionHeader
        title="试用期待办"
        actions={
          <ButtonLink size="small" variant="quiet" href="/probation">
            试用期管理
          </ButtonLink>
        }
      />
      {current?.error ? (
        <div role="alert" className={styles.row}>
          {current.error}
          <Button size="small" onClick={() => setRefresh((n) => n + 1)}>
            重新读取
          </Button>
        </div>
      ) : !current?.data ? (
        <p role="status">正在读取…</p>
      ) : (
        current.data.tasks.map((task) => (
          <div className={styles.row} key={task.caseId + "/" + task.key}>
            <div>
              <strong>
                {task.employeeName} · {task.title}
              </strong>
              <p data-overdue={!!task.dueOn && task.dueOn < today}>
                {task.dueOn
                  ? (task.dueOn < today ? "已逾期 · " : "截止 ") + task.dueOn
                  : "待补日期"}
              </p>
            </div>
            <ButtonLink
              href={probationTaskLink(task.caseId, task.key)}
              size="small"
              variant="secondary"
            >
              去办理
            </ButtonLink>
          </div>
        ))
      )}
      {compact && current?.data?.hasMore && (
        <ButtonLink size="small" href="/inbox#probation-work">
          查看全部试用期待办
        </ButtonLink>
      )}
      {!compact && (page > 1 || current?.data?.hasMore) && (
        <CursorPagination label="试用期待办翻页" page={page} hasNext={Boolean(current?.data?.hasMore)} onPageChange={setPage} />
      )}
    </ToneCard>
  );
}
