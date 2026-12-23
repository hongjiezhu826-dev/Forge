"use client";

import { DateInput } from "../../components/ui/DateInput";
import { useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { m } from "motion/react";
import { FORGE_SPRINGS } from "../../design-system/motionPresets";
import { Button } from "../../components/ui/Button";
import { ModalShell } from "../../components/ui/Dialog";
import { FileUploadField } from "../../components/ui/FileUploadField";
import { Field } from "../../components/ui/Field";
import { InlineNotice } from "../../components/ui/InlineNotice";
import { useSiteMotion } from "../../components/ui/Motion";
import { OdometerNumber } from "../../components/ui/motion/primitives";
import { BreadcrumbSeparator, PageShell } from "../../components/ui/PageShell";
import { SectionHeader } from "../../components/ui/SectionHeader";
import { tenantFetch } from "../../../lib/client/tenantFetch";
import type { LeaveSnapshot } from "../../../db/hrBotLeaveBalances";

const endpoint = "/api/admin/hr-bot-leave-balances";
const shanghai = new Intl.DateTimeFormat("zh-CN", {
  year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
  timeZone: "Asia/Shanghai", hourCycle: "h23",
});

function SnapshotDetail({ snapshot, animateFill = false }: { snapshot: LeaveSnapshot; animateFill?: boolean }) {
  const { reducedMotion } = useSiteMotion();
  const fillRatio = snapshot.rowCount > 0 ? Math.min(1, Math.max(0.18, snapshot.rowCount / Math.max(snapshot.rowCount, 1))) : 0;
  return <>
    <dl className="leave-snapshot-metadata">
      <div><dt>来源文件</dt><dd>{snapshot.sourceFileName}</dd></div>
      <div><dt>导出时间</dt><dd><time dateTime={snapshot.exportedAt}>{shanghai.format(new Date(snapshot.exportedAt))}</time></dd></div>
      <div><dt>上传时间</dt><dd><time dateTime={snapshot.uploadedAt}>{shanghai.format(new Date(snapshot.uploadedAt))}</time></dd></div>
      <div><dt>上传人</dt><dd>{snapshot.uploadedBy}</dd></div>
      <div><dt>员工人数</dt><dd>{animateFill ? <OdometerNumber value={snapshot.rowCount} /> : snapshot.rowCount}</dd></div>
    </dl>
    {animateFill && snapshot.rowCount > 0 && (
      <div className="leave-snapshot-fill-track" aria-hidden="true">
        <m.span
          key={snapshot.id}
          className="leave-snapshot-fill-bar"
          initial={reducedMotion ? false : { scaleX: 0 }}
          animate={{ scaleX: fillRatio }}
          transition={reducedMotion ? { duration: 0 } : FORGE_SPRINGS.expressive}
        />
      </div>
    )}
  </>;
}

export function LeaveBalanceWorkspace({ initialSnapshots }: { initialSnapshots: LeaveSnapshot[] }) {
  const [snapshots, setSnapshots] = useState(initialSnapshots);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const submitting = useRef(false);
  const current = snapshots.find(snapshot => snapshot.isCurrent);
  const history = snapshots.filter(snapshot => !snapshot.isCurrent);

  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current) return;
    const form = new FormData(event.currentTarget);
    const time = String(form.get("exportedAt"));
    form.set("exportedAt", time + (time.length === 16 ? ":00" : "") + "+08:00");
    submitting.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await tenantFetch(endpoint, { method: "POST", body: form });
      if (!response.ok) {
        const detail = await response.json() as { error?: string };
        throw new Error(detail.error ?? "上传失败，请稍后重试。");
      }
      const { snapshot } = await response.json() as { snapshot: LeaveSnapshot };
      setSnapshots(previous => [snapshot, ...previous.map(entry => ({ ...entry, isCurrent: false }))]);
      setNotice(`余额表已生效，包含 ${snapshot.rowCount} 名员工。`);
      setOpen(false);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "上传失败，请稍后重试。");
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  return <PageShell className="leave-balance-page" density="compact" title="假期余额"
    breadcrumbs={<><Link href="/today">工作台</Link><BreadcrumbSeparator /><Link href="/profile/hr-bot">HR 问答日志</Link><BreadcrumbSeparator /><span aria-current="page">假期余额</span></>}
    actions={<Button variant="primary" aria-haspopup="dialog" onClick={() => { setError(""); setOpen(true); }}>上传余额表</Button>}>
    <div className="leave-snapshot-layout">
      {notice && <InlineNotice tone="success">{notice}</InlineNotice>}
      <section className="leave-snapshot-card" aria-label="当前快照">
        <SectionHeader title="当前快照" />
        {current ? <SnapshotDetail snapshot={current} animateFill /> : <p className="leave-snapshot-empty">尚未上传余额表。</p>}
      </section>
      <section className="leave-snapshot-archive" aria-label="历史快照">
        <SectionHeader title="历史快照" />
        {!history.length ? <p className="leave-snapshot-empty">暂无历史快照。</p> : <ol className="leave-snapshot-history">
          {history.map(snapshot => <li className="leave-snapshot-card" key={snapshot.id}>
            <SnapshotDetail snapshot={snapshot} />
          </li>)}
        </ol>}
      </section>
    </div>
    {open && <ModalShell open title="上传假期余额表" className="leave-upload-dialog" busy={busy} onClose={() => setOpen(false)}
      bodyForm={{ id: "leave-upload", onSubmit: upload }}
      secondary={<Button disabled={busy} onClick={() => setOpen(false)}>取消</Button>}
      primary={<Button variant="primary" form="leave-upload" type="submit" loading={busy}>上传并生效</Button>}>
      <div className="leave-upload-fields">
        <FileUploadField label="飞书假期余额表" typeHint="仅接收 .xlsx，最大 10 MB。" required name="file" accept=".xlsx" disabled={busy} />
        <Field label="导出时间" required>
          <DateInput type="datetime-local" name="exportedAt" step={1} disabled={busy} />
        </Field>
        {error && <InlineNotice tone="error">{error}</InlineNotice>}
      </div>
    </ModalShell>}
  </PageShell>;
}
