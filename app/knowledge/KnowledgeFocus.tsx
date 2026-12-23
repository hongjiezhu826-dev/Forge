"use client";

import { useEffect } from "react";
import { ButtonLink } from "../components/ui/Button";
import { InlineNotice } from "../components/ui/InlineNotice";
import { knowledgeRecordId } from "./knowledgeNavigation";

export function KnowledgeFocus({ focus = "", authorizedIds, visibleIds = authorizedIds }: {
  focus?: string;
  authorizedIds: string[];
  visibleIds?: string[];
}) {
  const available = authorizedIds.includes(focus);
  const visible = visibleIds.includes(focus);
  useEffect(() => {
    if (!focus || !available || !visible) return;
    const target = document.getElementById(knowledgeRecordId(focus));
    if (!target) return;
    target.querySelectorAll("details").forEach(detail => { detail.open = true; });
    target.dataset.located = "true";
    target.focus({ preventScroll: true });
    target.scrollIntoView?.({ block: "start", behavior: "instant" });
    const timer = window.setTimeout(() => { delete target.dataset.located; }, 5000);
    return () => { window.clearTimeout(timer); delete target.dataset.located; };
  }, [available, focus, visible]);
  if (!focus || (available && visible)) return null;
  return <InlineNotice title="资料定位结果" tone="warning">
    <p>{available ? "目标资料未显示在当前筛选结果中。" : "目标资料已删除或不在当前访问范围内。"}</p>
    <ButtonLink href="/knowledge-hub" size="small" variant="secondary">返回资料目录</ButtonLink>
  </InlineNotice>;
}
