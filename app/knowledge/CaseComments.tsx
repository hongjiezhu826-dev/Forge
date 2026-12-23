"use client";

import { tenantFetch as fetch } from "../../lib/client/tenantFetch";

import { FormEvent, useEffect, useState } from "react";
import { CheckCircle2, ListPlus, MessageCircle, Send, Trash2 } from "lucide-react";

import { ActionBar } from "../components/ui/ActionBar";
import { useDialogs } from "../components/DialogProvider";
import { Button, IconButton } from "../components/ui/Button";
import { Disclosure } from "../components/ui/Disclosure";
import { Field } from "../components/ui/Field";
import { EmptyState } from "../components/ui/EmptyState";
import { InlineNotice } from "../components/ui/InlineNotice";
import { PersonAvatar } from "../components/ui/PersonAvatar";
import type { KnowledgeComment } from "../../db/knowledgeComments";

export function CaseComments({ knowledgeId }: { knowledgeId: string }) {
  const dialogs = useDialogs();
  const [open, setOpen] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [loadError, setLoadError] = useState("");
  const [comments, setComments] = useState<KnowledgeComment[]>([]);
  const [currentUsername, setCurrentUsername] = useState("");
  const [isOwner, setIsOwner] = useState(false);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const [actioning, setActioning] = useState("");
  const [actioned, setActioned] = useState<Set<string>>(new Set());
  const [removing, setRemoving] = useState("");
  const loading = open && !loaded && !loadError;

  useEffect(() => {
    if (!open || loaded) return;
    const controller = new AbortController();
    fetch(`/api/knowledge/comments?knowledgeId=${encodeURIComponent(knowledgeId)}`, { signal: controller.signal })
      .then(async (response) => {
        const data = (await response.json()) as {
          comments?: KnowledgeComment[];
          currentUsername?: string;
          isOwner?: boolean;
          error?: string;
        };
        if (controller.signal.aborted) return;
        if (!response.ok) throw new Error(data.error || "评论读取失败。");
        setComments(data.comments ?? []);
        setCurrentUsername(data.currentUsername ?? "");
        setIsOwner(Boolean(data.isOwner));
        setLoaded(true);
      })
      .catch((caught) => {
        if (!controller.signal.aborted) setLoadError(caught instanceof Error ? caught.message : "评论读取失败。");
      });
    return () => controller.abort();
  }, [knowledgeId, loaded, open, loadAttempt]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft.trim() || sending) return;
    setSending(true);
    setError("");
    try {
      const response = await fetch("/api/knowledge/comments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ knowledgeId, content: draft }),
      });
      const data = (await response.json()) as {
        comment?: KnowledgeComment;
        error?: string;
      };
      if (!response.ok || !data.comment) {
        throw new Error(data.error || "评论发布失败。");
      }
      setComments((current) => [...current, data.comment!]);
      setDraft("");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "评论发布失败。");
    } finally {
      setSending(false);
    }
  }

  async function remove(comment: KnowledgeComment) {
    if (removing || !(await dialogs.confirm({
      title: "删除这条评论？",
      description: "删除后，这条评论将从资料讨论中移除。",
      confirmLabel: "删除评论",
      tone: "danger",
    }))) return;
    setRemoving(comment.id);
    setError("");
    try {
      const response = await fetch("/api/knowledge/comments", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ knowledgeId, id: comment.id }),
      });
      const data = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) throw new Error(data.error || "评论删除失败，请重试。");
      setComments((current) => current.filter((item) => item.id !== comment.id));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "评论删除失败，请重试。");
    } finally {
      setRemoving("");
    }
  }

  async function convertToAction(comment: KnowledgeComment) {
    if (!currentUsername || actioning) return;
    setActioning(comment.id);
    setError("");
    try {
      const response = await fetch("/api/operations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: "work-item",
          itemType: "follow-up",
          assignedTo: currentUsername,
          sourceType: "knowledge-comment",
          sourceId: comment.id,
          title: `跟进知识讨论：${comment.content.slice(0, 80)}`,
          detail: `来自 ${comment.displayName || `@${comment.username}`} 的评论\n${comment.content}`,
          metadata: {
            originPath: `/knowledge?case=${encodeURIComponent(knowledgeId)}`,
            knowledgeId,
            senderUsername: comment.username,
          },
        }),
      });
      const data = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) throw new Error(data.error || "无法转为待办。");
      setActioned((current) => new Set(current).add(comment.id));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "无法转为待办。");
    } finally {
      setActioning("");
    }
  }

  return (
    <Disclosure
      actionId={`knowledge-comments-${knowledgeId}`}
      className="case-comments"
      expanded={open}
      label={<span className="case-comments-label"><MessageCircle aria-hidden="true" size={16} strokeWidth={1.8} />案例讨论 {loaded ? comments.length : ""}</span>}
      marker={<MessageCircle size={16} strokeWidth={1.8} />}
      onExpandedChange={(expanded) => { if (expanded && !loaded) setLoadError(""); setOpen(expanded); }}
    >
        <div className="case-comments-panel">
          <header>
            <b>讨论这条案例</b>
          </header>
          {loading && <p role="status">正在读取评论…</p>}
          {loadError && <InlineNotice title="评论读取失败" tone="error"><p>{loadError}</p><Button actionId={`knowledge-comments-reload-${knowledgeId}`} onClick={() => { setLoadError(""); setLoadAttempt((value) => value + 1); }} variant="secondary">重新加载评论</Button></InlineNotice>}
          {error && <p role="alert">{error}</p>}
          {comments.length === 0 && loaded && <EmptyState variant="empty" title="还没有评论" description="可以先谈谈这份资料适用于哪些情况。" />}
          {comments.map((comment) => (
            <article className="editorial-prose" key={comment.id}>
              <div className="case-comment-byline">
                <PersonAvatar name={comment.displayName || comment.username} size="sm" />
                <b>{comment.displayName || comment.username}</b>
                <time dateTime={comment.createdAt}>{new Date(comment.createdAt).toLocaleString("zh-CN")}</time>
              </div>
              <p>{comment.content}</p>
              <Button
                actionId={`knowledge-comment-action-${comment.id}`}
                className="case-comment-action"
                disabled={Boolean(actioning) || actioned.has(comment.id)}
                icon={actioned.has(comment.id) ? <CheckCircle2 size={15} strokeWidth={1.8} /> : <ListPlus size={15} strokeWidth={1.8} />}
                onClick={() => void convertToAction(comment)}
                size="small"
                variant="secondary"
              >
                {actioned.has(comment.id) ? "已转为待办" : actioning === comment.id ? "处理中…" : "转为待办"}
              </Button>
              {(isOwner ||
                comment.username.toLowerCase() ===
                  currentUsername.toLowerCase()) && (
                <IconButton
                  actionId={`knowledge-comment-delete-${comment.id}`}
                  className="case-comment-delete"
                  label="删除评论"
                  disabled={Boolean(removing)}
                  loading={removing === comment.id}
                  onClick={() => remove(comment)}
                  tone="danger"
                  tooltip="删除评论"
                >
                  <Trash2 size={15} strokeWidth={1.8} />
                </IconButton>
              )}
            </article>
          ))}
          <form onSubmit={submit}>
            <Field label="新增讨论">
              <textarea
                maxLength={1_000}
                onChange={(event) => setDraft(event.target.value)}
                placeholder="例如：这个机制成立的前提是什么？在什么情境下不应复用？"
                rows={3}
                value={draft}
              />
            </Field>
            <ActionBar label="案例讨论操作">
              <Button actionId={`knowledge-comment-send-${knowledgeId}`} disabled={!draft.trim()} icon={<Send size={16} strokeWidth={1.8} />} loading={sending} type="submit" variant="primary">发布评论</Button>
            </ActionBar>
          </form>
        </div>
    </Disclosure>
  );
}
