"use client";

import { ListOrdered } from "lucide-react";
import { useCallback, useId, useLayoutEffect, useRef, useState, type ButtonHTMLAttributes, type MouseEvent, type ReactNode } from "react";
import * as Toolbar from "@radix-ui/react-toolbar";
import { getTransitionRegion, transitionContent } from "../../../lib/client/contentTransitions";
import { ToneInput } from "../../../vendor/tone/ui/input";
import { Button } from "./Button";
import { useSiteMotion } from "./Motion";
import { TonePagination, TonePaginationArrow } from "../../../vendor/tone/ui/pagination";
import { Popover, usePopoverLifecycle } from "./Popover";

export type PaginationProps = {
  /** Animate only the incoming content inside a scrolling list with "entry". */
  contentTransition?: "snapshot" | "entry";
  disabled?: boolean;
  label?: string;
  onPageChange: (page: number) => void | Promise<void | boolean>;
  page: number;
  pageCount: number;
  total?: number;
  summary?: ReactNode;
  dir?: "ltr" | "rtl";
  strings?: Partial<PaginationStrings>;
  getForm?: { action: string; fields: readonly (readonly [string, string])[] };
};

export type PaginationStrings = { navigation: string; previous: string; next: string; page: (page: number) => string; jump: string; pageInput: string; pageCount: (count: number) => string; submit: string };
const defaultStrings: PaginationStrings = { navigation: "页码导航", previous: "上一页", next: "下一页", page: value => `第 ${value} 页`, jump: "跳转页码", pageInput: "页码", pageCount: value => `共 ${value} 页`, submit: "跳转" };

function NativePageJump({ form, current, total, text, onChange }: {
  form: NonNullable<PaginationProps["getForm"]>;
  current: number;
  total: number;
  text: PaginationStrings;
  onChange: (value: number, trigger: HTMLElement) => void;
}) {
  const id = useId();
  const details = useRef<HTMLDetailsElement>(null);
  const trigger = useRef<HTMLElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const surface = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const close = useCallback(() => { if (details.current) details.current.open = false; }, []);
  // The native disclosure may already have been opened before React attached.
  useLayoutEffect(() => { setOpen(Boolean(details.current?.open)); }, []);
  usePopoverLifecycle({ open, onDismiss: close, triggerRef: trigger, surfaceRef: surface, initialFocusRef: input });
  return <details className="ui-popover-anchor" ref={details} suppressHydrationWarning onToggle={event=>setOpen(event.currentTarget.open)}>
    <summary className="ui-popover-trigger" ref={trigger} aria-label={text.jump} aria-haspopup="dialog" role="button">
      <ListOrdered aria-hidden="true" size={16}/><span aria-hidden="true" className="ui-pagination__jump-label">{text.jump}</span>
    </summary>
    <div role="dialog" aria-label={text.jump} className="ui-popover-surface" data-align="end" data-side="top" ref={surface}>
      <form method="get" action={form.action} className="ui-pagination__jump-form" onSubmit={event=>{
        const next = Number(new FormData(event.currentTarget).get("page"));
        if (!trigger.current || !Number.isInteger(next) || next < 1 || next > total) return;
        event.preventDefault();
        close();
        trigger.current.focus({ preventScroll: true });
        onChange(next, trigger.current);
      }}>
        {form.fields.map(([key,value],i)=><input type="hidden" name={key} value={value} key={i}/>)}
        <label htmlFor={id}>{text.pageInput}</label><span>{text.pageCount(total)}</span>
        <ToneInput id={id} ref={input} name="page" key={current} defaultValue={current} inputMode="numeric" type="number" min={1} max={total} step={1} required onFocus={e=>e.currentTarget.select()}/>
        <Button type="submit" variant="primary">{text.submit}</Button>
      </form>
    </div>
  </details>;
}

export function Pagination({
  contentTransition = "entry",
  disabled = false,
  label = "分页",
  onPageChange,
  page,
  pageCount,
  total: totalItems,
  summary,
  dir,
  strings,
  getForm,
}: PaginationProps) {
  const text = { ...defaultStrings, ...strings };
  const totalPages = Math.max(1, Math.floor(pageCount));
  const current = Math.min(totalPages, Math.max(1, Math.floor(page)));
  const jumpId = useId();
  const nativeFormId = useId();
  const [pointerPage, setPointerPage] = useState<number | null>(null);
  const navigation = useRef<HTMLElement>(null);
  const jumpInput = useRef<HTMLInputElement>(null);
  const jumpTrigger = useRef<HTMLButtonElement>(null);
  const [jumpOpen, setJumpOpen] = useState(false);
  const [jumpValue, setJumpValue] = useState("");
  const motion = useSiteMotion();
  const changePage = (next: number, control: HTMLElement) => {
    if (disabled || next === current || next < 1 || next > totalPages) return;
    const animate = motion.enabled && !motion.reducedMotion && motion.getInputMode() === "pointer";
    setPointerPage(animate ? next : null);
    transitionContent({
      kind: "page", direction: next > current ? 1 : -1,
      entryOnly: contentTransition === "entry",
      update: () => onPageChange(next), region: () => getTransitionRegion(control, "page"),
      enabled: animate, reducedMotion: motion.reducedMotion,
    });
  };

  function pageButtonAttrs(target: number): ButtonHTMLAttributes<HTMLButtonElement> {
    return getForm ? { type: "submit", form: nativeFormId, name: "page", value: target } : { type: "button" };
  }
  const onPageClick = (event: MouseEvent<HTMLButtonElement>) => {
    const target = Number(event.currentTarget.dataset.pageTarget);
    if (!Number.isInteger(target)) return;
    if (getForm) event.preventDefault();
    changePage(target, event.currentTarget);
  };
  if (totalItems === 0) return null;
  const count = summary ?? (typeof totalItems === "number" ? <>共 {Math.max(0, totalItems)} 项</> : null);
  if (totalPages === 1) {
    return count == null ? null : <div className="ui-pagination" dir={dir}><span className="ui-pagination__summary">{count}</span></div>;
  }

  return (
    <nav aria-label={label} className="ui-pagination" dir={dir} ref={navigation}>
      <span aria-hidden={summary === undefined && typeof totalItems !== "number" ? "true" : undefined} className="ui-pagination__summary">
        {count}
      </span>
      <div className="ui-pagination__actions">
        {getForm && <form hidden id={nativeFormId} method="get" action={getForm.action}>
          {getForm.fields.map(([key,value],i)=><input key={i} type="hidden" name={key} value={value}/>)}
        </form>}
        <Toolbar.Root aria-label={text.navigation} dir={dir} className="ui-pagination__controls">
          <Toolbar.Button asChild>
            <TonePaginationArrow direction="previous" aria-label={text.previous} data-page-target={current - 1}
              disabled={disabled || current <= 1} {...pageButtonAttrs(current - 1)} onClick={onPageClick} />
          </Toolbar.Button>
          <TonePagination
            page={current}
            pageCount={totalPages}
            pageLabel={text.page}
            animate={pointerPage === current && motion.enabled && !motion.reducedMotion}
            pageProps={value => ({
              ...pageButtonAttrs(value), disabled, onClick: onPageClick, "data-page-target": value,
              "data-page-total": totalPages,
              "aria-description": value === current ? text.pageCount(totalPages) : undefined,
            })}
            renderPage={(value, button) => (
              <span className="ui-pagination__slot" key={value}
                data-distance={value === current ? "current" : Math.abs(value - current) === 1 ? "near" : "far"}
                data-optional={totalPages > 5 && Math.abs(value - current) > 1 ? "true" : undefined}>
                <Toolbar.Button asChild>{button}</Toolbar.Button>
              </span>
            )}
          />
          <Toolbar.Button asChild>
            <TonePaginationArrow direction="next" aria-label={text.next} data-page-target={current + 1}
              disabled={disabled || current >= totalPages} {...pageButtonAttrs(current + 1)} onClick={onPageClick} />
          </Toolbar.Button>
        </Toolbar.Root>
        {totalPages > 5 && <span className="ui-pagination__jump">{getForm && !disabled
        ? <NativePageJump form={getForm} current={current} total={totalPages} text={text} onChange={changePage}/>
        : <Popover label={text.jump} anchorRef={navigation} triggerRef={jumpTrigger} align="end" side="top" disabled={disabled} initialFocusRef={jumpInput} open={jumpOpen} onOpenChange={open => { setJumpOpen(open); if (open) setJumpValue(String(current)); }} triggerContent={<><ListOrdered aria-hidden="true" size={16} /><span aria-hidden="true" className="ui-pagination__jump-label">{text.jump}</span><span className="sr-only">{text.jump}</span></>}>
          <form className="ui-pagination__jump-form" onSubmit={event => {
            event.preventDefault();
            const next = Number(jumpValue);
            if (!Number.isInteger(next) || next < 1 || next > totalPages) return;
            const trigger = jumpTrigger.current!;
            setJumpOpen(false);
            trigger.focus({ preventScroll: true });
            changePage(next, trigger);
          }}>
            <label htmlFor={jumpId}>{text.pageInput}</label><span>{text.pageCount(totalPages)}</span>
            <ToneInput id={jumpId} ref={jumpInput} onFocus={event => event.currentTarget.select()} inputMode="numeric" type="number" min={1} max={totalPages} step={1} required value={jumpValue} onChange={event => setJumpValue(event.target.value)} />
            <Button type="submit" variant="primary">{text.submit}</Button>
          </form>
        </Popover>}</span>}
      </div>
    </nav>
  );
}

/** Sequential navigation for cursor-backed lists whose final page count is unknown. */
export function CursorPagination({page, hasNext, disabled = false, label = "分页", summary, onPageChange}: {
  page: number;
  hasNext: boolean;
  disabled?: boolean;
  label?: string;
  summary?: ReactNode;
  onPageChange: (page: number) => void | Promise<void | boolean>;
}) {
  const motion = useSiteMotion();
  const change = (next: number, control: HTMLElement) => {
    if (disabled || next < 1 || (next > page && !hasNext)) return;
    transitionContent({kind: "page", direction: next > page ? 1 : -1, entryOnly: true, update: () => onPageChange(next), region: () => getTransitionRegion(control, "page"), enabled: motion.enabled && !motion.reducedMotion && motion.getInputMode() === "pointer", reducedMotion: motion.reducedMotion});
  };
  return <nav aria-label={label} className="ui-pagination ui-pagination--cursor">
    <span className="ui-pagination__summary" aria-hidden={summary === undefined ? "true" : undefined}>{summary}</span>
    <Toolbar.Root aria-label="页码导航" className="ui-pagination__controls">
      <Toolbar.Button asChild><TonePaginationArrow direction="previous" aria-label="上一页" disabled={disabled || page <= 1} onClick={event => change(page - 1, event.currentTarget)} /></Toolbar.Button>
      <span className="ui-pagination__cursor-page" aria-current="page">第 {page} 页</span>
      <Toolbar.Button asChild><TonePaginationArrow direction="next" aria-label="下一页" disabled={disabled || !hasNext} onClick={event => change(page + 1, event.currentTarget)} /></Toolbar.Button>
    </Toolbar.Root>
  </nav>;
}
