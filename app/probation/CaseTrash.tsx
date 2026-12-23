"use client";

import { useId, useLayoutEffect, useRef, useState } from "react";
import { Archive, Trash2 } from "lucide-react";
import { Button, IconButton } from "../components/ui/Button";
import { ChoiceSelect } from "../components/ui/ChoiceSelect";
import { DialogPresence, ModalShell } from "../components/ui/Dialog";
import { Pagination } from "../components/ui/Pagination";
import type { CaseSummary } from "../../lib/probation/types";
import type {
  ProbationTrashItem,
  ProbationTrashClearResult,
  ProbationTrashList,
  ProbationTrashResult,
} from "../../lib/probation/trashTypes";
import { casePath, localDate, timestamp, useResource, useSave } from "./shared";
import { CaseResultBody, type CasePresenceProps } from "./CaseDialog";

type CaseIdentity = Pick<
  CaseSummary,
  "id" | "employeeName" | "employeeNo" | "department" | "position" | "endsOn" | "revision"
>;
type RemoveProps = {
  record: CaseIdentity;
  onDeleted: () => void;
  onReload: () => void;
};

export function useCaseDeletion(onDeleted: () => void, onReload: () => void) {
  const [record, setRecord] = useState<CaseIdentity | null>(null);
  const [reason, setReason] = useState("");
  const [customReason, setCustomReason] = useState("");
  const formId = useId();
  const cancel = useRef<HTMLButtonElement>(null);
  const note = reason === "其他" ? customReason.trim() : reason;
  const save = useSave<ProbationTrashResult>(() => {
    onDeleted();
    setRecord(null);
  }, undefined, "");
  function begin(selected: CaseIdentity) {
    save.reset();
    setReason("");
    setCustomReason("");
    setRecord(selected);
  }
  function close() { setRecord(null); }

  const title = record ? "删除" + record.employeeName + "的试用期档案？" : "";
  const body = record && <>
    <p>工号 {record.employeeNo || "未填写"} · 试用到期 {localDate(record.endsOn) || "待补日期"}</p>
    {(record.department || record.position) && <p>{[record.department, record.position].filter(Boolean).join(" · ")}</p>}
    <p>移入回收站后将停止相关待办提醒。</p>
    <form id={formId} className="pb-delete-form" onSubmit={event => {
      event.preventDefault();
      if (note) void save.send(casePath(record.id) + "/trash", { expectedRevision: record.revision, reason: note });
    }}>
      <label>删除原因<ChoiceSelect aria-label="删除原因" required value={reason} disabled={save.busy} placeholder="请选择原因" onValueChange={setReason} options={[
        { value: "", label: "请选择原因" },
        { value: "员工未实际入职", label: "员工未实际入职" },
        { value: "重复建档", label: "重复建档" },
        { value: "其他", label: "其他" },
      ]} /></label>
      {reason === "其他" && <label>具体原因<textarea required maxLength={500} value={customReason} disabled={save.busy} onChange={e => setCustomReason(e.target.value)}/></label>}
      {save.error && <div role="alert" className="pb-trash-error">{save.error}{" "}
        <Button size="small" onClick={() => { close(); onReload(); }}>重新读取档案</Button>
      </div>}
    </form>
  </>;
  const secondary = <Button ref={cancel} disabled={save.busy} onClick={close}>取消</Button>;
  const primary = <Button variant="danger" form={formId} type="submit" loading={save.busy} disabled={!note}>确认删除</Button>;
  return { begin, close, record, title, body, secondary, primary, cancel, busy: save.busy };
}

export function TrashCaseButton({ record, onDeleted, onReload }: RemoveProps) {
  const deletion = useCaseDeletion(onDeleted, onReload);
  return <>
    <IconButton size="small" className="pb-trash-trigger" label={"删除" + record.employeeName + "的试用期档案"}
      tooltip={false} onClick={() => deletion.begin(record)}><Trash2 size={16}/></IconButton>
    <DialogPresence>{deletion.record && <ModalShell open title={deletion.title} className="pb-trash-dialog"
      busy={deletion.busy} onClose={deletion.close} initialFocusRef={deletion.cancel}
      secondary={deletion.secondary} primary={deletion.primary}>{deletion.body}</ModalShell>}</DialogPresence>
  </>;
}

const pageSize = 20;

type ClearScope = Pick<ProbationTrashList, "clearSnapshot" | "clearableCount" | "retainedCount">;

function RecycleDialog({
  onClose,
  onRestored,
  open = true,
  ...presence
}: CasePresenceProps & {
  onClose: () => void;
  onRestored: (name: string) => void;
}) {
  const [page, setPage] = useState(1);
  const [name, setName] = useState("");
  const [pending, setPending] = useState<ProbationTrashItem | null>(null);
  const [clearScope, setClearScope] = useState<ClearScope | null>(null);
  const [receipt, setReceipt] = useState<ProbationTrashClearResult | null>(null);
  const clearTrigger = useRef<HTMLButtonElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const done = useRef<HTMLButtonElement>(null);
  const surface = useRef<HTMLDivElement>(null);
  const previousStep = useRef("");
  const step = clearScope ? "clear" : name ? "restored" : "";
  useLayoutEffect(() => {
    if (step === "clear") cancel.current?.focus();
    else if (step === "restored") done.current?.focus();
    else if (previousStep.current) {
      const target = previousStep.current === "clear" && !clearTrigger.current?.disabled ? clearTrigger.current
        : surface.current?.closest("[role=dialog]")?.querySelector<HTMLButtonElement>(".ui-overlay-header button");
      target?.focus({ preventScroll: true });
    }
    previousStep.current = step;
  }, [step]);
  const list = useResource<ProbationTrashList | null>(
    "/api/probation/trash?page=" + page + "&pageSize=" + pageSize,
  );
  const lastPage = Math.max(1, Math.ceil((list.data?.total ?? 0) / pageSize));
  const pageExpired = !!list.data && page > lastPage;
  if (pageExpired) setPage(lastPage);
  function reload() {
    list.setData(null);
    list.refresh();
  }
  function reloadAfterClear() {
    setClearScope(null);
    setPage(1);
    reload();
  }
  const restore = useSave<ProbationTrashResult>(
    (result) => {
      const data = list.data;
      const restored = data?.items.find((item) => item.id === result.id);
      if (data?.items.length === 1 && page > 1) setPage(page - 1);
      const employee = restored?.employeeName || pending?.employeeName || "";
      setName(employee);
      onRestored(employee);
      reload();
    },
    undefined,
    "",
  );
  const clear = useSave<ProbationTrashClearResult>(result => {
    setReceipt(result);
    reloadAfterClear();
  }, undefined, "");
  const needsReload = !!clear.errorStatus && clear.errorStatus >= 400 && clear.errorStatus < 500;
  function closeStep() {
    if (clearScope) setClearScope(null);
    else if (name) setName("");
    else onClose();
  }
  return (
    <ModalShell {...presence} open={open} title={clearScope ? "清空回收站？" : name ? "档案已恢复" : "试用期档案回收站"}
      closeLabel={step ? "返回回收站" : "关闭"} className="pb-trash-dialog pb-recycle-dialog"
      busy={clear.busy || restore.busy} onClose={closeStep}
      secondary={clearScope && <Button ref={cancel} disabled={clear.busy} onClick={closeStep}>取消</Button>}
      primary={clearScope ? needsReload ? <Button onClick={reloadAfterClear}>重新读取回收站</Button>
        : <Button variant="danger" loading={clear.busy} onClick={() => void clear.send("/api/probation/trash/clear", { snapshot: clearScope.clearSnapshot })}>
          {clear.error ? "重试本次清空" : "确认永久删除"}
        </Button> : name ? <Button ref={done} variant="primary" onClick={closeStep}>完成</Button> : undefined}>
      {clearScope && <>
        <p>将永久删除你可管理的 {clearScope.clearableCount} 份已删除试用期档案，包含回收站所有分页。删除后无法恢复。</p>
        {clearScope.retainedCount > 0 && <p>另有 {clearScope.retainedCount} 份档案已被任职资格或人才盘点引用，将保留在回收站。</p>}
        {clear.error && <p role="alert" className="pb-trash-error">{clear.error}</p>}
      </>}
      {name && <CaseResultBody result={{ title: "档案已恢复", description: "已恢复" + name + "的试用期档案。",
        details: [["员工", name], ["下一步", "回到工作台查看当前事项"]] }}/>}
      <div ref={surface} hidden={!!step} inert={!!step}>
      <div className="pb-recycle-tools">
        <span>{list.data && `已删除档案共 ${list.data.total} 份`}</span>
        <Button ref={clearTrigger} size="small" className="pb-bin-clear-trigger" icon={<Trash2 size={15}/>}
          disabled={restore.busy || pageExpired || !list.data?.clearSnapshot || !list.data.clearableCount}
          onClick={() => {
            if (!list.data) return;
            const {clearSnapshot, clearableCount, retainedCount} = list.data;
            clear.reset();
            setReceipt(null);
            setClearScope({clearSnapshot, clearableCount, retainedCount});
          }}>
          清空回收站
        </Button>
      </div>
      {receipt && <p role="status" className="pb-bin-notice">已永久删除 {receipt.deletedCount} 份试用期档案。{receipt.retainedCount > 0 && `保留 ${receipt.retainedCount} 份已引用档案。`}{receipt.cleanupPending && "附件正在清理。"}</p>}
      {!step && (list.error ? (
        <div role="alert">
          {list.error}{" "}
          <Button size="small" onClick={reload}>
            重新读取回收站
          </Button>
        </div>
      ) : !list.data || pageExpired ? (
        <p role="status">正在读取回收站…</p>
      ) : (
        <>
          {list.data.retainedCount > 0 && <p className="pb-bin-retained">其中 {list.data.retainedCount} 份档案已被任职资格或人才盘点引用，清空时将保留。</p>}
          {list.data.items.length ? (
            <ul className="pb-recycle-list">
              {list.data.items.map((item) => (
                <li key={item.id}>
                  <div>
                    <strong>
                      {item.employeeName} · {item.employeeNo || "工号未填写"}
                    </strong>
                    <p>试用到期 {localDate(item.endsOn) || "待补日期"}</p>
                    <p>
                      {timestamp(item.deletedAt)} · {item.deletedByName} 删除
                    </p>
                    {item.deleteReason && <p>删除原因　{item.deleteReason}</p>}
                  </div>
                  <Button
                    size="small"
                    disabled={restore.busy}
                    loading={restore.busy && pending?.id === item.id}
                    aria-label={"恢复" + item.employeeName + "的试用期档案"}
                    onClick={() => {
                      setName("");
                      setReceipt(null);
                      setPending(item);
                      void restore.send(casePath(item.id) + "/restore", {
                        expectedRevision: item.revision,
                      });
                    }}
                  >
                    恢复档案
                  </Button>
                </li>
              ))}
            </ul>
          ) : (
            <p>回收站为空。</p>
          )}
          {list.data.total > pageSize && (
            <Pagination
              label="回收站分页"
              page={page}
              pageCount={Math.ceil(list.data.total / pageSize)}
              total={list.data.total}
              disabled={restore.busy}
              onPageChange={setPage}
            />
          )}
        </>
      ))}
      {restore.error && (
        <p role="alert" className="pb-trash-error">
          {restore.error}{" "}
          <Button size="small" onClick={reload}>
            刷新回收站
          </Button>
        </p>
      )}
      </div>
    </ModalShell>
  );
}

export function ProbationRecycleBin({
  onRestored,
}: {
  onRestored: (name: string) => void;
}) {
  const [open, setOpen] = useState(false);
  return <>
    <Button className="pb-recycle-trigger" aria-haspopup="dialog" aria-expanded={open} icon={<Archive size={16}/>}
      onClick={() => setOpen(true)}>回收站</Button>
    <DialogPresence>{open && <RecycleDialog onRestored={onRestored} onClose={() => setOpen(false)}/>}</DialogPresence>
  </>;
}
