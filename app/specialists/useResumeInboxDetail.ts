"use client";

import { useEffect, useState } from "react";
import { fetchForgeJson } from "../ai/forgeApiClient";
import type { MailInboxItem } from "./resumeInboxView";

type LoadedDetail = { key: string; item?: MailInboxItem; error?: string; refreshIndex?: boolean };

export function useResumeInboxDetail(row: MailInboxItem | undefined, unlinked: boolean, enabled: boolean) {
  const id = enabled && row?.detailDeferred ? row.id : "";
  const version = id ? row?.updatedAt || "" : "";
  const [state, setState] = useState<LoadedDetail | null>(null);
  const [attempt, setAttempt] = useState(0);
  const key = id ? JSON.stringify([id, version, unlinked, attempt]) : "";

  useEffect(() => {
    if (!id) return;
    const controller = new AbortController();
    const params = new URLSearchParams({ view: "detail", id });
    if (unlinked) params.set("queue", "unlinked");
    void fetchForgeJson<{ item?: MailInboxItem; error?: string }>(`/api/recruitment-mail?${params}`, { signal: controller.signal })
      .then(({ response, data }) => {
        if (controller.signal.aborted) return;
        if (!response.ok) {
          setState({ key, error: data.error || "简历详情读取失败。", refreshIndex: [403, 404, 409].includes(response.status) });
          return;
        }
        const item = data.item;
        if (!item || item.id !== id || item.detailDeferred || (item.updatedAt || "") !== version ||
            typeof item.resumeExcerpt !== "string" || typeof item.reviewNote !== "string") {
          setState({ key, error: "未取得与当前清单一致的简历详情。", refreshIndex: true });
          return;
        }
        setState({ key, item });
      }).catch(error => {
        if (!controller.signal.aborted) setState({ key, error: error instanceof Error ? error.message : "简历详情读取失败。" });
      });
    return () => controller.abort();
  }, [id, version, unlinked, key]);

  const current = key && state?.key === key ? state : undefined;
  return {
    item: current?.item, error: current?.error, refreshIndex: current?.refreshIndex,
    retry: () => setAttempt(value => value + 1),
  };
}
