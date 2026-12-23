"use client";

import { useEffect, useState } from "react";
import type { getDueAssignments } from "../../db/todaySummary";
import { tenantFetch } from "../../lib/client/tenantFetch";
import { ToneListCell } from "../../vendor/tone/ui/list-cell";
import { Button } from "../components/ui/Button";

type DueItems = Awaited<ReturnType<typeof getDueAssignments>>;
const previewSize = 3;

export function DueTasks({ active, close }: { active: boolean; close: () => void }) {
  const [result, setResult] = useState<DueItems | "failed">();
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    if (!active || result) return;
    const controller = new AbortController();
    const { signal } = controller;
    async function load() {
      try {
        const response = await tenantFetch("/api/summary/due", { cache: "no-store", signal });
        if (!response.ok) throw new Error("Due assignments unavailable");
        const { items } = await response.json() as { items: DueItems };
        if (!Array.isArray(items)) throw new Error("Missing due assignments");
        if (!signal.aborted) setResult(items);
      } catch {
        if (!signal.aborted) setResult("failed");
      }
    }
    void load();
    return () => controller.abort();
  }, [active, result]);

  return (
    <div className="global-due-tasks" role="group" aria-label="今天到期及逾期">
      <div className="global-due-title">今天到期及逾期</div>
      {!result ? <p role="status">正在读取到期事项…</p> : result === "failed" ? (
        <div role="alert">
          <span>暂时无法读取到期事项。</span>
          <Button variant="quiet" size="small" onClick={() => setResult(undefined)}>重试</Button>
        </div>
      ) : result.length === 0 ? <p>没有今天到期或已逾期的事项。</p> : (
        <>
          {(expanded ? result : result.slice(0, previewSize)).map(item => (
            <ToneListCell
              key={item.id}
              title={item.title}
              description={item.overdue ? "已逾期" : undefined}
              value={item.label}
              href={"/inbox?owner=assigned&status=pending&focus=" + encodeURIComponent(item.id)}
              onClick={close}
            />
          ))}
          {result.length > previewSize && (
            <Button variant="quiet" size="small" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
              {expanded ? "收起清单" : "查看全部 " + result.length + " 项"}
            </Button>
          )}
        </>
      )}
    </div>
  );
}
