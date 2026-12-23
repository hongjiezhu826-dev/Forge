"use client";

import { useEffect, useRef, useState } from "react";
import { AlertTriangle, Download, Search, Sparkles } from "lucide-react";
import { useHydrated } from "../../../lib/client/useHydrated";
import { tenantFetch } from "../../../lib/client/tenantFetch";
import {
  summarizeCeilingTelemetry,
  type CeilingAnswers,
  type CeilingOwnerExport,
  type CeilingOwnerSummary,
  type CrossDiagnosis,
} from "../../../lib/assessment/ceiling/contracts";
import type { CombinedOwnerExport, CombinedOwnerSummary } from "../../../lib/assessment/combined/contracts";
import type { TeamCrossDiagnosisRow } from "../../../db/ceilingAssessment";
import { useDialogs } from "../../components/DialogProvider";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import { Button } from "../../components/ui/Button";
import { DataTable, type DataTableColumn } from "../../components/ui/DataTable";
import { DialogPresence, Drawer, OverlayBody, OverlayHeader } from "../../components/ui/Dialog";
import { Field } from "../../components/ui/Field";
import { InlineNotice } from "../../components/ui/InlineNotice";
import { Pagination } from "../../components/ui/Pagination";
import { StatusTag, type StatusTagProps } from "../../components/ui/StatusTag";
import { ToneTabs, ToneTabPanel } from "../../../vendor/tone/ui/tabs";
import { TonePageTransition } from "../../../vendor/tone/ui/page-transition";
import {
  CeilingAnswersView,
  CeilingReport,
  downloadCeilingAnswersHtml,
  downloadCeilingReportHtml,
} from "../../profile/assessment/CeilingReport";
import { CombinedReportView, downloadCombinedReportHtml } from "../../profile/assessment/CombinedReportView";
import "../../profile/assessment/assessment.css";

const pageSize = 20;
type ListResult = { items: CeilingOwnerSummary[]; total: number };
type DetailResult = { item: CeilingOwnerExport; crossDiagnosis: CrossDiagnosis | null };
type View = "answers" | "report";

const rowTime = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Asia/Shanghai",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

const CROSS_STATUS: Record<CrossDiagnosis["badgeTone"], NonNullable<StatusTagProps["status"]>> = {
  star: "success",
  alert: "danger",
  growth: "info",
  steady: "neutral",
  neutral: "draft",
};

async function readCeilingAdmin<T>(query: string, signal?: AbortSignal): Promise<T> {
  const response = await tenantFetch("/api/admin/ceiling-assessments?" + query, { signal, cache: "no-store" });
  if (!response.ok) {
    const body = (await response.json()) as { error?: string };
    throw new Error(body.error || "未能读取潜能上限测评记录。");
  }
  return response.json();
}

function useCeilingAdmin<T>(query: string, reloadKey = 0) {
  const [data, setData] = useState<T>();
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    async function run() {
      try {
        const body = await readCeilingAdmin<T>(query, controller.signal);
        if (!controller.signal.aborted) setData(body);
      } catch (reason) {
        if (!controller.signal.aborted) {
          setError(reason instanceof Error ? reason.message : "未能读取潜能上限测评记录。");
        }
      }
    }
    void run();
    return () => controller.abort();
  }, [query, reloadKey]);
  return { data, error };
}

const reviewTabs = [
  { value: "answers", label: "原始答卷" },
  { value: "report", label: "得分与报告" },
] as const;

const TELEMETRY_STATUS: Record<ReturnType<typeof summarizeCeilingTelemetry>["level"], NonNullable<StatusTagProps["status"]>> = {
  none: "neutral",
  normal: "success",
  attention: "warning",
  high_attention: "danger",
};

function formatDurationSeconds(seconds: number): string {
  if (seconds < 60) return `${seconds} 秒`;
  const mins = Math.floor(seconds / 60);
  const rem = seconds % 60;
  return rem > 0 ? `${mins} 分 ${rem} 秒` : `${mins} 分钟`;
}

function OwnerTelemetryCard({ answers }: { answers: CeilingAnswers }) {
  const summary = summarizeCeilingTelemetry(answers);
  return (
    <section className="review-telemetry" data-level={summary.level} aria-label="作答过程参考（仅所有者和站点管理员可见）">
      <header className="review-telemetry-head">
        <strong>作答过程参考（仅所有者和站点管理员可见 · 不影响评分）</strong>
        <StatusTag status={TELEMETRY_STATUS[summary.level]}>{summary.label}</StatusTag>
      </header>
      <p className="review-telemetry-note">{summary.note}</p>
      {summary.hasData && (
        <div className="review-telemetry-metrics">
          <span>文本总字数：<strong>{summary.totalChars}</strong> 字</span>
          <span>活跃编辑时长：<strong>{formatDurationSeconds(summary.totalActiveSeconds)}</strong></span>
          <span>
            累计粘贴：<strong>{summary.totalPastedChars}</strong> 字（{summary.totalPasteCount} 次，占{" "}
            {Math.round(summary.pasteRatio * 100)}%）
          </span>
          {summary.charsPerMinute !== null && (
            <span>折算速率：<strong>{summary.charsPerMinute}</strong> 字/分钟</span>
          )}
        </div>
      )}
      {summary.flaggedFields.length > 0 && (
        <ul className="review-telemetry-flags">
          {summary.flaggedFields.map(flag => (
            <li key={flag.key}>
              <strong>{flag.label}</strong>（共 {flag.chars} 字，活跃 {formatDurationSeconds(flag.activeSeconds)}）：
              {flag.reason}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function CeilingDetailDrawer({
  id,
  displayName,
  username,
  completedAt,
  initial,
  open,
  close,
  onExitComplete,
}: {
  id: string;
  displayName: string;
  username: string;
  completedAt: string;
  initial: View;
  open: boolean;
  close: () => void;
  onExitComplete?: () => void;
}) {
  const [view, setView] = useState<View>(initial);
  const { data, error } = useCeilingAdmin<DetailResult>("id=" + encodeURIComponent(id));
  const subjectLabel = `${displayName}（@${username}）`;

  return (
    <Drawer
      open={open}
      motion="smooth"
      onExitComplete={onExitComplete}
      size="wide"
      className="assessment-review"
      onClose={close}
      ariaLabel={displayName + "的潜能上限测评"}
    >
      <OverlayHeader
        title={displayName}
        onClose={close}
        description={
          <span className="review-identity">
            <span className="review-username" title={"@" + username}>
              @{username}
            </span>
            <time dateTime={completedAt}>{rowTime.format(new Date(completedAt))}</time>
          </span>
        }
      />
      <ToneTabs<View>
        items={reviewTabs}
        value={view}
        onChange={setView}
        ariaLabel="查看潜能上限测评"
        size="md"
        className="review-tabs"
        rootClassName="review-views"
      >
        <TonePageTransition transitionKey={view} className="review-page">
          {reviewTabs.map(({ value }) => (
            <ToneTabPanel value={value} key={value} keepMounted className="review-panel">
              {view === value && (
                <OverlayBody>
                  {error ? (
                    <InlineNotice tone="error">{error}</InlineNotice>
                  ) : !data ? (
                    <p role="status">正在读取潜能上限测评…</p>
                  ) : view === "answers" ? (
                    <>
                      <OwnerTelemetryCard answers={data.item.answers} />
                      <div className="review-export-answer">
                        <Button
                          variant="secondary"
                          icon={<Download size={16} />}
                          onClick={() =>
                            downloadCeilingAnswersHtml({
                              answers: data.item.answers,
                              completedAt: data.item.completedAt,
                              subjectLabel,
                              filePrefix: displayName,
                            })
                          }
                        >
                          导出答卷
                        </Button>
                      </div>
                      <CeilingAnswersView answers={data.item.answers} />
                    </>
                  ) : (
                    <>
                      <OwnerTelemetryCard answers={data.item.answers} />
                      <CeilingReport
                        item={{
                          id: data.item.id,
                          answers: data.item.answers,
                          report: data.item.report,
                          createdAt: data.item.completedAt,
                          updatedAt: data.item.completedAt,
                        }}
                        crossDiagnosis={data.crossDiagnosis}
                        subjectLabel={subjectLabel}
                        filePrefix={displayName}
                        hideRawToggle
                      />
                    </>
                  )}
                </OverlayBody>
              )}
            </ToneTabPanel>
          ))}
        </TonePageTransition>
      </ToneTabs>
    </Drawer>
  );
}

function CeilingTable({
  query,
  page,
  onPageChange,
  onDeleted,
}: {
  query: string;
  page: number;
  onPageChange: (page: number) => void;
  onDeleted: (page: number) => void;
}) {
  const { data, error } = useCeilingAdmin<ListResult>(query);
  const [selection, setSelection] = useState<{ row: CeilingOwnerSummary; initial: View }>();
  const [target, setTarget] = useState<CeilingOwnerSummary>();
  const [deleting, setDeleting] = useState(false);
  const [failure, setFailure] = useState("");
  const [exporting, setExporting] = useState<{ id: string; view: View }>();
  const [exportError, setExportError] = useState("");
  const dialogs = useDialogs();

  async function exportRecord(row: CeilingOwnerSummary, view: View) {
    if (exporting) return;
    if (
      view === "answers" &&
      !(await dialogs.confirm({
        title: "导出这份原始答卷？",
        description: `${row.displayName}（@${row.username}）\n${rowTime.format(new Date(row.completedAt))} 完成\n答卷包含个人深度自述，请妥善保存。`,
        confirmLabel: "继续导出",
      }))
    ) {
      return;
    }
    setExporting({ id: row.id, view });
    setExportError("");
    try {
      const detail = await readCeilingAdmin<DetailResult>("id=" + encodeURIComponent(row.id));
      const subjectLabel = `${row.displayName}（@${row.username}）`;
      if (view === "answers") {
        downloadCeilingAnswersHtml({
          answers: detail.item.answers,
          completedAt: detail.item.completedAt,
          subjectLabel,
          filePrefix: row.displayName,
        });
      } else {
        downloadCeilingReportHtml({
          report: detail.item.report,
          completedAt: detail.item.completedAt,
          subjectLabel,
          crossDiagnosis: detail.crossDiagnosis,
          filePrefix: row.displayName,
        });
      }
    } catch (reason) {
      setExportError(reason instanceof Error ? reason.message : "导出失败，请重试。");
    } finally {
      setExporting(undefined);
    }
  }

  async function remove(row: CeilingOwnerSummary, total: number) {
    if (deleting) return;
    setDeleting(true);
    setFailure("");
    try {
      const response = await tenantFetch("/api/admin/ceiling-assessments", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: row.id, completedAt: row.completedAt, confirm: true }),
      });
      const result = (await response.json()) as { deleted?: boolean; error?: string };
      if (!response.ok || !result.deleted) throw new Error(result.error || "删除未完成，请刷新后核对。");
      onDeleted(Math.min(page, Math.max(1, Math.ceil((total - 1) / pageSize))));
    } catch (reason) {
      setFailure(reason instanceof Error ? reason.message : "删除未完成，请刷新后核对。");
      setDeleting(false);
    }
  }

  if (error) return <InlineNotice tone="error">{error}</InlineNotice>;
  if (!data) return <p role="status">正在读取潜能上限测评记录…</p>;

  const columns: DataTableColumn<CeilingOwnerSummary>[] = [
    {
      key: "employee",
      header: "员工",
      render: row => (
        <strong className="review-employee" title={row.displayName}>
          {row.displayName}
        </strong>
      ),
    },
    {
      key: "username",
      header: "账号",
      render: row => (
        <span className="review-account" title={"@" + row.username}>
          @{row.username}
        </span>
      ),
    },
    {
      key: "tier",
      header: "潜能上限档位",
      render: row => (
        <span className="ceiling-gov-tier">
          <StatusTag status={row.tierLabel === "高潜能上限" ? "success" : row.tierLabel === "中高潜能上限" ? "info" : "neutral"}>
            {row.tierLabel}
          </StatusTag>
          {typeof row.averageScore === "number" && <span className="ceiling-muted">{row.averageScore.toFixed(2)}</span>}
        </span>
      ),
    },
    {
      key: "date",
      header: "完成时间",
      render: row => <time dateTime={row.completedAt}>{rowTime.format(new Date(row.completedAt))}</time>,
    },
    {
      key: "actions",
      header: "操作",
      align: "right",
      render: row => (
        <div className="review-actions">
          <Button size="small" onClick={() => setSelection({ row, initial: "answers" })}>
            查看答卷
          </Button>
          <Button size="small" variant="secondary" onClick={() => setSelection({ row, initial: "report" })}>
            查看结果
          </Button>
          <Button
            size="small"
            loading={exporting?.id === row.id && exporting.view === "answers"}
            disabled={Boolean(exporting)}
            onClick={() => void exportRecord(row, "answers")}
          >
            导出答卷
          </Button>
          <Button
            size="small"
            loading={exporting?.id === row.id && exporting.view === "report"}
            disabled={Boolean(exporting)}
            onClick={() => void exportRecord(row, "report")}
          >
            导出报告
          </Button>
          <Button
            className="review-delete"
            size="small"
            variant="danger"
            disabled={Boolean(exporting)}
            onClick={() => {
              setFailure("");
              setTarget(row);
            }}
          >
            删除
          </Button>
        </div>
      ),
    },
  ];

  return (
    <>
      {exportError && <InlineNotice tone="error">{exportError}</InlineNotice>}
      <DataTable
        className="review-records ceiling-gov-table"
        mobileLayout="card-stack"
        caption="已完成的潜能上限与方向测评"
        columns={columns}
        getRowKey={row => row.id}
        rows={data.items}
        emptyMessage={query.includes("&q=") ? "没有匹配的潜能上限测评记录。" : "当前企业暂无已完成的潜能上限测评。"}
      />
      {data.total > 0 && (
        <Pagination
          label="潜能上限测评分页"
          onPageChange={onPageChange}
          page={page}
          pageCount={Math.ceil(data.total / pageSize)}
          total={data.total}
        />
      )}
      <DialogPresence>
        {target && (
          <ConfirmDialog
            key={target.id}
            open
            busy={deleting}
            title="永久删除这份潜能上限测评？"
            confirmLabel="确认永久删除"
            description={`${target.displayName}（@${target.username}）\n${rowTime.format(new Date(target.completedAt))}\n本次答卷和报告将永久删除，无法恢复。`}
            error={failure}
            onCancel={() => {
              if (!deleting) setTarget(undefined);
            }}
            onConfirm={() => void remove(target, data.total)}
          />
        )}
      </DialogPresence>
      <DialogPresence>
        {selection && (
          <CeilingDetailDrawer
            key={selection.row.id + selection.initial}
            open
            id={selection.row.id}
            displayName={selection.row.displayName}
            username={selection.row.username}
            completedAt={selection.row.completedAt}
            initial={selection.initial}
            close={() => setSelection(undefined)}
          />
        )}
      </DialogPresence>
    </>
  );
}

export function CeilingGovernanceList() {
  const ready = useHydrated();
  const [deleted, setDeleted] = useState(false);
  const [text, setText] = useState("");
  const [filter, setFilter] = useState({ q: "", page: 1, search: 0 });
  const list = useRef<HTMLDivElement>(null);
  const query = new URLSearchParams({ offset: String((filter.page - 1) * pageSize) });
  if (filter.q) query.set("q", filter.q);

  return (
    <div className="ceiling-gov-panel">
      <fieldset className="review-tools" disabled={!ready} aria-label="潜能上限测评查询">
        <form
          role="search"
          aria-label="查找潜能上限测评"
          onSubmit={event => {
            event.preventDefault();
            setDeleted(false);
            setFilter({ q: text.trim(), page: 1, search: filter.search + 1 });
          }}
        >
          <Field label="查找员工" className="review-search">
            <input
              type="search"
              aria-label="员工姓名或账号"
              placeholder="姓名或账号"
              value={text}
              onChange={event => {
                setDeleted(false);
                setText(event.target.value);
                if (!event.target.value) setFilter({ ...filter, q: "", page: 1 });
              }}
            />
          </Field>
          <Button type="submit" variant="primary" icon={<Search size={16} />}>
            查询
          </Button>
        </form>
      </fieldset>
      {deleted && <p role="status">该次潜能上限测评的答卷和报告已永久删除。</p>}
      <div className="review-list" tabIndex={-1} ref={list}>
        <CeilingTable
          key={filter.search + query.toString()}
          query={query.toString()}
          page={filter.page}
          onDeleted={page => {
            setDeleted(true);
            setFilter({ ...filter, page, search: filter.search + 1 });
            list.current?.focus();
          }}
          onPageChange={page => {
            setDeleted(false);
            setFilter({ ...filter, page });
            list.current?.focus();
          }}
        />
      </div>
    </div>
  );
}

export function TeamCrossDiagnosisPanel() {
  const [rev, setRev] = useState(0);
  const { data, error } = useCeilingAdmin<{ items: TeamCrossDiagnosisRow[] }>("cross=1", rev);
  const [selection, setSelection] = useState<TeamCrossDiagnosisRow>();
  const [combinedOpen, setCombinedOpen] = useState<{ id: string; displayName: string; username: string; completedAt: string }>();
  const [generatingUserId, setGeneratingUserId] = useState<string>("");
  const [genError, setGenError] = useState("");
  const [genNotice, setGenNotice] = useState("");

  async function triggerCombined(row: TeamCrossDiagnosisRow) {
    if (generatingUserId) return;
    setGeneratingUserId(row.userId);
    setGenError("");
    setGenNotice("");
    try {
      const res = await tenantFetch("/api/admin/combined-assessments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "generate", userId: row.userId }),
      });
      const body = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(body.error || "综合报告生成发起失败。");
      setGenNotice(`已为 ${row.displayName} 发起双测综合报告生成，稍后刷新即可查看（两份独立报告保留不变）。`);
      setRev(v => v + 1);
    } catch (caught) {
      setGenError(caught instanceof Error ? caught.message : "综合报告生成发起失败。");
    } finally {
      setGeneratingUserId("");
    }
  }

  if (error) return <InlineNotice tone="error">{error}</InlineNotice>;
  if (!data) return <p role="status">正在汇总团队双测交叉诊断…</p>;

  const alertCount = data.items.filter(item => item.diagnosis.isMisfitAlert).length;
  const columns: DataTableColumn<TeamCrossDiagnosisRow>[] = [
    {
      key: "employee",
      header: "员工",
      render: row => (
        <div>
          <strong className="review-employee">{row.displayName}</strong>
          <span className="review-account">@{row.username}</span>
        </div>
      ),
    },
    {
      key: "ceiling",
      header: "潜能上限（工具二）",
      render: row => (
        <span>
          {row.diagnosis.ceilingLabel}
          {row.diagnosis.ceilingAverage !== null ? ` · ${row.diagnosis.ceilingAverage.toFixed(2)}` : ""}
        </span>
      ),
    },
    {
      key: "fulfillment",
      header: "潜能发挥度（工具一）",
      render: row => (
        <span>
          {row.diagnosis.fulfillmentLabel}
          {row.diagnosis.fulfillmentAverage !== null ? ` · ${row.diagnosis.fulfillmentAverage.toFixed(2)}` : ""}
        </span>
      ),
    },
    {
      key: "quadrant",
      header: "交叉象限",
      render: row => (
        <StatusTag status={CROSS_STATUS[row.diagnosis.badgeTone]}>
          {row.diagnosis.isMisfitAlert && <AlertTriangle size={13} aria-hidden="true" />} {row.diagnosis.title}
        </StatusTag>
      ),
    },
    {
      key: "advice",
      header: "重点管理建议",
      render: row => <p className="ceiling-cross-advice">{row.diagnosis.actionAdvice}</p>,
    },
    {
      key: "actions",
      header: "操作",
      align: "right",
      render: row => (
        <div className="review-actions">
          <Button size="small" variant="secondary" onClick={() => setSelection(row)}>
            查看上限报告
          </Button>
          {row.combinedStatus === "completed" && row.combinedId ? (
            <Button
              size="small"
              variant="primary"
              icon={<Sparkles size={14} />}
              onClick={() =>
                setCombinedOpen({
                  id: row.combinedId!,
                  displayName: row.displayName,
                  username: row.username,
                  completedAt: row.ceilingCompletedAt,
                })
              }
            >
              查看综合报告
            </Button>
          ) : (
            <Button
              size="small"
              variant="primary"
              icon={<Sparkles size={14} />}
              disabled={Boolean(generatingUserId) || row.combinedStatus === "analyzing"}
              loading={generatingUserId === row.userId}
              onClick={() => void triggerCombined(row)}
            >
              {row.combinedStatus === "analyzing" ? "综合生成中…" : "生成综合报告"}
            </Button>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="ceiling-gov-panel">
      {alertCount > 0 && (
        <InlineNotice tone="warning" title={`发现 ${alertCount} 位疑似「岗位压制 / 人岗错配」高潜成员`}>
          这些成员在陌生场景中展现出明显偏高的潜能上限，但现岗潜能发挥度偏低，已自动置顶。建议切勿仅凭现岗发挥度归类，优先核对其上限报告中的适宜赛道并安排活水访谈。
        </InlineNotice>
      )}
      {genError && <InlineNotice tone="error">{genError}</InlineNotice>}
      {genNotice && <InlineNotice tone="info">{genNotice}</InlineNotice>}
      <DataTable
        className="ceiling-cross-table"
        mobileLayout="card-stack"
        caption="团队双测交叉诊断列表"
        columns={columns}
        getRowKey={row => row.userId}
        rows={data.items}
        emptyMessage="当前暂无同时完成「潜能发挥度测评」与「潜能上限与方向测评」的成员。"
      />
      <DialogPresence>
        {selection && (
          <CeilingDetailDrawer
            key={selection.ceilingId}
            open
            id={selection.ceilingId}
            displayName={selection.displayName}
            username={selection.username}
            completedAt={selection.ceilingCompletedAt}
            initial="report"
            close={() => setSelection(undefined)}
          />
        )}
      </DialogPresence>
      <DialogPresence>
        {combinedOpen && (
          <CombinedDetailDrawer
            key={combinedOpen.id}
            open
            id={combinedOpen.id}
            displayName={combinedOpen.displayName}
            username={combinedOpen.username}
            completedAt={combinedOpen.completedAt}
            close={() => setCombinedOpen(undefined)}
          />
        )}
      </DialogPresence>
    </div>
  );
}

async function readCombinedAdmin<T>(query: string, signal?: AbortSignal): Promise<T> {
  const response = await tenantFetch("/api/admin/combined-assessments?" + query, { signal, cache: "no-store" });
  if (!response.ok) {
    const body = (await response.json()) as { error?: string };
    throw new Error(body.error || "未能读取双测综合报告。");
  }
  return response.json();
}

function CombinedDetailDrawer({
  id,
  displayName,
  username,
  completedAt,
  open,
  close,
}: {
  id: string;
  displayName: string;
  username: string;
  completedAt: string;
  open: boolean;
  close: () => void;
}) {
  const [data, setData] = useState<{ item: CombinedOwnerExport }>();
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    readCombinedAdmin<{ item: CombinedOwnerExport }>("id=" + encodeURIComponent(id), controller.signal)
      .then(body => {
        if (!controller.signal.aborted) setData(body);
      })
      .catch(err => {
        if (!controller.signal.aborted) setError(err instanceof Error ? err.message : "读取综合报告失败。");
      });
    return () => controller.abort();
  }, [id]);

  const subjectLabel = `${displayName}（@${username}）`;
  return (
    <Drawer open={open} motion="smooth" size="wide" className="assessment-review" onClose={close} ariaLabel={displayName + "的双测综合报告"}>
      <OverlayHeader
        title={`${displayName} · 双测综合报告`}
        onClose={close}
        description={
          <span className="review-identity">
            <span className="review-username">@{username}</span>
            <time dateTime={completedAt}>{rowTime.format(new Date(completedAt))}</time>
          </span>
        }
      />
      <OverlayBody>
        {error ? (
          <InlineNotice tone="error">{error}</InlineNotice>
        ) : !data ? (
          <p role="status">正在读取双测综合报告…</p>
        ) : (
          <CombinedReportView
            report={data.item.report}
            completedAt={data.item.completedAt}
            subjectLabel={subjectLabel}
            filePrefix={displayName}
          />
        )}
      </OverlayBody>
    </Drawer>
  );
}

export function CombinedGovernanceList() {
  const ready = useHydrated();
  const [text, setText] = useState("");
  const [filter, setFilter] = useState({ q: "", page: 1, search: 0 });
  const [data, setData] = useState<{ items: CombinedOwnerSummary[]; total: number }>();
  const [error, setError] = useState("");
  const [deleted, setDeleted] = useState(false);
  const [selection, setSelection] = useState<CombinedOwnerSummary>();
  const [target, setTarget] = useState<CombinedOwnerSummary>();
  const [deleting, setDeleting] = useState(false);
  const [failure, setFailure] = useState("");
  const [exportingId, setExportingId] = useState("");
  const [exportError, setExportError] = useState("");

  const query = new URLSearchParams({ offset: String((filter.page - 1) * pageSize) });
  if (filter.q) query.set("q", filter.q);
  const queryString = query.toString();

  useEffect(() => {
    const controller = new AbortController();
    readCombinedAdmin<{ items: CombinedOwnerSummary[]; total: number }>(queryString, controller.signal)
      .then(body => {
        if (!controller.signal.aborted) {
          setData(body);
          setError("");
        }
      })
      .catch(err => {
        if (!controller.signal.aborted) setError(err instanceof Error ? err.message : "未能读取综合报告列表。");
      });
    return () => controller.abort();
  }, [queryString, filter.search]);

  async function exportOne(row: CombinedOwnerSummary) {
    if (exportingId) return;
    setExportingId(row.id);
    setExportError("");
    try {
      const { item } = await readCombinedAdmin<{ item: CombinedOwnerExport }>("id=" + encodeURIComponent(row.id));
      downloadCombinedReportHtml({
        report: item.report,
        completedAt: item.completedAt,
        subjectLabel: `${row.displayName}（@${row.username}）`,
        filePrefix: row.displayName,
      });
    } catch (reason) {
      setExportError(reason instanceof Error ? reason.message : "导出失败。");
    } finally {
      setExportingId("");
    }
  }

  async function removeOne(row: CombinedOwnerSummary, total: number) {
    if (deleting) return;
    setDeleting(true);
    setFailure("");
    try {
      const response = await tenantFetch("/api/admin/combined-assessments", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: row.id, completedAt: row.completedAt, confirm: true }),
      });
      const result = (await response.json()) as { deleted?: boolean; error?: string };
      if (!response.ok || !result.deleted) throw new Error(result.error || "删除未完成。");
      setTarget(undefined);
      setDeleted(true);
      setFilter(prev => ({
        ...prev,
        page: Math.min(prev.page, Math.max(1, Math.ceil((total - 1) / pageSize))),
        search: prev.search + 1,
      }));
    } catch (reason) {
      setFailure(reason instanceof Error ? reason.message : "删除未完成。");
    } finally {
      setDeleting(false);
    }
  }

  const columns: DataTableColumn<CombinedOwnerSummary>[] = [
    {
      key: "employee",
      header: "员工",
      render: row => <strong className="review-employee">{row.displayName}</strong>,
    },
    {
      key: "username",
      header: "账号",
      render: row => <span className="review-account">@{row.username}</span>,
    },
    {
      key: "quadrant",
      header: "交叉诊断象限",
      render: row => (
        <StatusTag status={row.status === "analyzing" ? "warning" : row.isMisfitAlert ? "danger" : "info"}>
          {row.quadrantTitle}
        </StatusTag>
      ),
    },
    {
      key: "date",
      header: "生成时间",
      render: row => <time dateTime={row.completedAt}>{rowTime.format(new Date(row.completedAt))}</time>,
    },
    {
      key: "actions",
      header: "操作",
      align: "right",
      render: row => (
        <div className="review-actions">
          <Button size="small" variant="secondary" disabled={row.status !== "completed"} onClick={() => setSelection(row)}>
            查看综合报告
          </Button>
          <Button
            size="small"
            disabled={row.status !== "completed" || Boolean(exportingId)}
            loading={exportingId === row.id}
            onClick={() => void exportOne(row)}
          >
            导出 HTML
          </Button>
          <Button
            className="review-delete"
            size="small"
            variant="danger"
            disabled={row.status !== "completed"}
            onClick={() => {
              setFailure("");
              setTarget(row);
            }}
          >
            删除
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div className="ceiling-gov-panel">
      <fieldset className="review-tools" disabled={!ready} aria-label="双测综合报告查询">
        <form
          role="search"
          aria-label="查找双测综合报告"
          onSubmit={event => {
            event.preventDefault();
            setDeleted(false);
            setFilter({ q: text.trim(), page: 1, search: filter.search + 1 });
          }}
        >
          <Field label="查找员工" className="review-search">
            <input
              type="search"
              aria-label="员工姓名或账号"
              placeholder="姓名或账号"
              value={text}
              onChange={event => {
                setDeleted(false);
                setText(event.target.value);
                if (!event.target.value) setFilter({ ...filter, q: "", page: 1 });
              }}
            />
          </Field>
          <Button type="submit" variant="primary" icon={<Search size={16} />}>
            查询
          </Button>
        </form>
      </fieldset>
      {deleted && <p role="status">该份双测综合报告已永久删除（独立测评报告均保留）。</p>}
      {exportError && <InlineNotice tone="error">{exportError}</InlineNotice>}
      {error ? (
        <InlineNotice tone="error">{error}</InlineNotice>
      ) : !data ? (
        <p role="status">正在读取双测综合报告记录…</p>
      ) : (
        <>
          <DataTable
            className="review-records ceiling-gov-table"
            mobileLayout="card-stack"
            caption="已生成的双测综合诊断报告"
            columns={columns}
            getRowKey={row => row.id}
            rows={data.items}
            emptyMessage={filter.q ? "没有匹配的双测综合报告。" : "当前企业暂无已生成的双测综合报告，可在「双测交叉诊断」页签一键为双测完成的成员生成。"}
          />
          {data.total > 0 && (
            <Pagination
              label="双测综合报告分页"
              onPageChange={page => setFilter(prev => ({ ...prev, page }))}
              page={filter.page}
              pageCount={Math.ceil(data.total / pageSize)}
              total={data.total}
            />
          )}
        </>
      )}
      <DialogPresence>
        {selection && (
          <CombinedDetailDrawer
            key={selection.id}
            open
            id={selection.id}
            displayName={selection.displayName}
            username={selection.username}
            completedAt={selection.completedAt}
            close={() => setSelection(undefined)}
          />
        )}
      </DialogPresence>
      <DialogPresence>
        {target && (
          <ConfirmDialog
            key={target.id}
            open
            busy={deleting}
            title="永久删除这份双测综合报告？"
            confirmLabel="确认永久删除"
            description={`${target.displayName}（@${target.username}）\n仅删除综合报告，该员工的两份独立测评报告均会完整保留。`}
            error={failure}
            onCancel={() => {
              if (!deleting) setTarget(undefined);
            }}
            onConfirm={() => void removeOne(target, data?.total ?? 0)}
          />
        )}
      </DialogPresence>
    </div>
  );
}
