"use client";

import { AlertTriangle, ArrowLeft, ExternalLink, Info, PencilLine, X } from "lucide-react";
import { cloneElement, type FormEventHandler, type ReactElement, type ReactNode, type RefObject, useCallback, useContext, useEffect, useId, useRef, useState } from "react";

import { ToneGlassSurfaceProvider } from "../../../vendor/tone/runtime";
import { ToneDialogBody, ToneDialogFooter, ToneDialogHeader } from "../../../vendor/tone/ui/dialog";
import { useToneVisualViewport } from "../../../vendor/tone/visual-viewport";
import { AccessibleOverlay, OverlayOpenContext } from "../../../lib/client/AccessibleOverlay";
import { ActionBar } from "./ActionBar";
import { Button, ButtonLink, IconButton } from "./Button";
import "./overlay-motion.css";

type OverlayProps = {
  ariaLabel?: string;
  backdropClassName?: string;
  children: ReactNode;
  className?: string;
  closeOnBackdrop?: boolean;
  closeOnEscape?: boolean;
  describedBy?: string;
  initialFocusRef?: RefObject<HTMLElement | null>;
  labelledBy?: string;
  lang?: string;
  motion?: "smooth";
  onClose: () => void;
  onExitComplete?: () => void;
  open: boolean;
};

export type DialogProps = OverlayProps & { size?: "sm" | "md" | "lg" };
export type DrawerProps = OverlayProps & { size?: "md" | "wide" | "xl"; placement?: "responsive" | "left" };

type DialogKind = "dialog" | "alert" | "prompt" | "drawer";

function classNames(...values: Array<string | undefined>) {
  return values.filter(Boolean).join(" ");
}

let scrollLocks = 0;
let priorOverflow = "";
let printSuspended = false;
function releaseScrollLockForPrint() {
  if (scrollLocks > 0 && !printSuspended) {
    printSuspended = true;
    document.body.style.overflow = priorOverflow;
  }
}
function restoreScrollLockAfterPrint() {
  if (printSuspended) {
    printSuspended = false;
    if (scrollLocks > 0) document.body.style.overflow = "hidden";
  }
}
function useScrollLock(open: boolean) {
  useEffect(() => {
    if (!open) return;
    if (scrollLocks === 0) {
      priorOverflow = document.body.style.overflow;
      printSuspended = false;
    }
    scrollLocks += 1;
    const printMedia = typeof window.matchMedia === "function" ? window.matchMedia("print") : null;
    if (printMedia?.matches) {
      printSuspended = true;
      document.body.style.overflow = priorOverflow;
    } else if (!printSuspended) {
      document.body.style.overflow = "hidden";
    }
    const onMediaChange = (event: MediaQueryListEvent) => {
      if (event.matches) releaseScrollLockForPrint();
      else restoreScrollLockAfterPrint();
    };
    window.addEventListener("beforeprint", releaseScrollLockForPrint);
    window.addEventListener("afterprint", restoreScrollLockAfterPrint);
    printMedia?.addEventListener("change", onMediaChange);
    return () => {
      window.removeEventListener("beforeprint", releaseScrollLockForPrint);
      window.removeEventListener("afterprint", restoreScrollLockAfterPrint);
      printMedia?.removeEventListener("change", onMediaChange);
      if (--scrollLocks === 0) {
        printSuspended = false;
        document.body.style.overflow = priorOverflow;
      }
    };
  }, [open]);
}

// The keyboard may pan the visual viewport without resizing the layout viewport.
// Keep the focused control inside the form's scroll area, between the fixed bars.
function fitFormToKeyboard(surface: HTMLElement, height: number) {
  const body = surface.querySelector<HTMLElement>(".ui-overlay-form > .ui-overlay-body");
  if (!body || !height || window.visualViewport?.scale !== 1) return;
  surface.style.setProperty("--ui-form-visible-height", height + "px");
  surface.toggleAttribute("data-compact-keyboard", height < 260);
  let frame = 0;
  const reveal = () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      const field = document.activeElement;
      if (!field || !body.contains(field)) return;
      const rect = field.getBoundingClientRect();
      const region = body.getBoundingClientRect();
      if (rect.top < region.top + 4 || rect.bottom > region.bottom - 4) {
        const group = field.closest(".ui-field");
        const target = group && group.getBoundingClientRect().height <= region.height - 8 ? group : field;
        target.scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" });
      }
    });
  };
  reveal();
  body.addEventListener("focusin", reveal);
  body.addEventListener("input", reveal);
  return () => {
    cancelAnimationFrame(frame);
    body.removeEventListener("focusin", reveal);
    body.removeEventListener("input", reveal);
    surface.style.removeProperty("--ui-form-visible-height");
    surface.removeAttribute("data-compact-keyboard");
  };
}

function DialogFrame({
  ariaLabel,
  backdropClassName,
  children,
  className,
  closeOnBackdrop,
  closeOnEscape,
  describedBy,
  initialFocusRef,
  kind,
  labelledBy,
  lang,
  motion = "smooth",
  onClose,
  onExitComplete,
  open,
  placement,
  size,
}: OverlayProps & { kind: DialogKind; placement?: DrawerProps["placement"]; size?: DialogProps["size"] | DrawerProps["size"] }) {
  const parentOpen = useContext(OverlayOpenContext);
  useScrollLock(open && parentOpen);
  const viewport = useToneVisualViewport({ enabled: open && parentOpen });
  const visibleHeight = viewport.isKeyboardOpen ? viewport.height : 0;
  const drawer = kind === "drawer";
  const sheet = drawer ? placement !== "left" : size === "md" || size === "lg";
  // AccessibleOverlay owns the portal surface. Set its size without wrapping its content.
  const sizeMarker = useCallback((node: HTMLTemplateElement | null) => {
    if (!node || !size) return;
    const surface = node.parentElement!;
    surface.dataset.overlaySize = size;
    const unbind = sheet ? fitFormToKeyboard(surface, visibleHeight) : undefined;
    return () => {
      unbind?.();
      delete surface.dataset.overlaySize;
    };
  }, [sheet, size, visibleHeight]);
  return (
    <AccessibleOverlay
      ariaLabel={ariaLabel}
      backdropClassName={classNames("ui-overlay-backdrop tone-modal-scrim", sheet ? "ui-overlay-backdrop--sheet" : undefined, backdropClassName)}
      closeOnBackdrop={closeOnBackdrop}
      closeOnEscape={closeOnEscape}
      describedBy={describedBy}
      initialFocusRef={initialFocusRef}
      labelledBy={labelledBy}
      lang={lang}
      motion={motion}
      onClose={onClose}
      onExitComplete={onExitComplete}
      open={open}
      surfaceClassName={classNames(
        drawer ? "ui-drawer" : "ui-dialog",
        "tone-glass-floating tone-scrollbar",
        placement === "left" ? "ui-drawer--left" : undefined,
        kind === "alert" ? "ui-alert-dialog" : undefined,
        kind === "prompt" ? "ui-prompt-dialog" : undefined,
        className,
      )}
      variant={drawer ? "drawer" : "dialog"}
    >
      <ToneGlassSurfaceProvider tier="floating">{children}</ToneGlassSurfaceProvider>
      {size && <template ref={sizeMarker} />}
    </AccessibleOverlay>
  );
}

export function Dialog(props: DialogProps) {
  return <DialogFrame {...props} kind="dialog" />;
}

export function AlertDialog(props: OverlayProps) {
  return <DialogFrame {...props} kind="alert" />;
}

export function PromptDialog(props: OverlayProps) {
  return <DialogFrame {...props} kind="prompt" />;
}

export function Drawer(props: DrawerProps) {
  return <DialogFrame {...props} kind="drawer" />;
}

type OverlayHeaderProps = {
  title: ReactNode;
  description?: ReactNode;
  headingId?: string;
  descriptionId?: string;
  hidden?: boolean;
  deepLinkHref?: string;
  deepLinkLabel?: string;
  onClose?: () => void;
  closeLabel?: string;
  closeDisabled?: boolean;
  actions?: ReactNode;
  leading?: ReactNode;
};

export function OverlayHeader({
  title,
  description,
  headingId,
  descriptionId,
  hidden,
  deepLinkHref,
  deepLinkLabel = "独立页打开",
  onClose,
  closeLabel = "关闭",
  closeDisabled = false,
  actions,
  leading,
}: OverlayHeaderProps) {
  return (
    <ToneDialogHeader className="ui-overlay-header items-center py-4" hidden={hidden}>
      {leading}
      <div className="ui-overlay-header__copy">
        <h2 id={headingId}>{title}</h2>
        {description != null && <div className="ui-overlay-header__description" id={descriptionId}>{description}</div>}
      </div>
      {(actions != null || deepLinkHref || onClose) && (
        <div className="ui-overlay-header__actions">
          {actions}
          {deepLinkHref && (
            <ButtonLink aria-label={deepLinkLabel} className="ui-icon-button ui-overlay-header__link px-0" variant="quiet" href={deepLinkHref} rel="noopener noreferrer" target="_blank" title={deepLinkLabel}>
              <span className="ui-icon-button__glyph"><ExternalLink aria-hidden="true" /></span>
            </ButtonLink>
          )}
          {onClose && <IconButton className="ui-overlay-header__close" disabled={closeDisabled} label={closeLabel} onClick={onClose} tooltip={false}><X /></IconButton>}
        </div>
      )}
    </ToneDialogHeader>
  );
}

const messageIcons = { danger: AlertTriangle, info: Info, prompt: PencilLine };

export function OverlayMessageIcon({ tone }: { tone: keyof typeof messageIcons }) {
  const Icon = messageIcons[tone];
  return <span aria-hidden="true" className="ui-overlay-message-icon" data-tone={tone}><Icon size={18} strokeWidth={1.8} /></span>;
}

export function OverlayBody({ children, hidden }: { children: ReactNode; hidden?: boolean }) {
  return <ToneDialogBody className="ui-overlay-body max-h-none" hidden={hidden}>{children}</ToneDialogBody>;
}

type FooterSlots = {
  danger?: ReactNode;
  secondary?: ReactNode;
  primary?: ReactNode;
};

export function OverlayFooter({ children, danger, secondary, primary }: FooterSlots & { children?: ReactNode }) {
  const hasSlots = danger != null || secondary != null || primary != null;
  return <ToneDialogFooter className="ui-overlay-footer">
    {hasSlots ? <ActionBar surface="footer" danger={danger} secondary={secondary} primary={primary}>{children}</ActionBar> : children}
  </ToneDialogFooter>;
}

type ModalShellProps = Omit<DialogProps, "labelledBy"> & FooterSlots & Pick<OverlayHeaderProps, "deepLinkHref" | "deepLinkLabel"> & {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  footer?: ReactNode;
  closable?: boolean;
  busy?: boolean;
  closeLabel?: string;
  bodyForm?: { id: string; className?: string; onSubmit: FormEventHandler<HTMLFormElement> };
};

export function ModalShell({
  actions, bodyForm, busy = false, children, closable = true, closeLabel,
  closeOnBackdrop, closeOnEscape, danger, deepLinkHref, deepLinkLabel, describedBy, description,
  footer, onClose, primary, secondary, title, ...props
}: ModalShellProps) {
  const titleId = useId();
  const descriptionId = useId();
  const canClose = closable && !busy;
  const hasFooter = (footer != null && footer !== false) || danger != null || secondary != null || primary != null;
  const body = <OverlayBody>{children}</OverlayBody>;
  return (
    <Dialog {...props} labelledBy={props.ariaLabel ? undefined : titleId}
      describedBy={describedBy ?? (description != null ? descriptionId : undefined)} closeOnBackdrop={canClose && closeOnBackdrop !== false}
      closeOnEscape={canClose && closeOnEscape !== false} onClose={onClose}>
      <OverlayHeader title={title} description={description} headingId={titleId} descriptionId={descriptionId} actions={actions}
        deepLinkHref={deepLinkHref} deepLinkLabel={deepLinkLabel}
        onClose={closable ? onClose : undefined} closeDisabled={busy} closeLabel={closeLabel} />
      {bodyForm ? <form id={bodyForm.id} className={classNames("ui-overlay-form", bodyForm.className)}
        onSubmit={bodyForm.onSubmit}>{body}</form> : body}
      {hasFooter && <OverlayFooter danger={danger} secondary={secondary} primary={primary}>{footer}</OverlayFooter>}
    </Dialog>
  );
}

type FormDialogProps = Omit<ModalShellProps, "bodyForm" | "footer" | "secondary" | "primary"> & {
  formId: string;
  formClassName?: string;
  onSubmit: FormEventHandler<HTMLFormElement>;
  submitLabel: ReactNode;
  submitDisabled?: boolean;
  cancelLabel?: ReactNode;
};

export function FormDialog({
  busy = false, cancelLabel = "取消", children, closable = true, formClassName, formId, onClose, onSubmit,
  submitDisabled, submitLabel, ...props
}: FormDialogProps) {
  return (
    <ModalShell {...props} busy={busy} closable={closable} onClose={onClose}
      bodyForm={{ id: formId, className: formClassName, onSubmit }}
      secondary={<Button disabled={busy || !closable} onClick={onClose}>{cancelLabel}</Button>}
      primary={<Button disabled={submitDisabled} form={formId} loading={busy} type="submit" variant="primary">{submitLabel}</Button>}>
      {children}
    </ModalShell>
  );
}

type DrawerSubViewProps = Pick<OverlayHeaderProps, "title" | "description" | "actions" | "onClose"> & {
  children: ReactNode;
  footer?: ReactNode;
  className?: string;
  onBack: () => void;
  backDisabled?: boolean;
};

export function DrawerSubView({ actions, backDisabled, children, className, description, footer, onBack, onClose, title }: DrawerSubViewProps) {
  const titleId = useId();
  const back = useRef<HTMLButtonElement>(null);
  useEffect(() => { back.current?.focus({ preventScroll: true }); }, []);

  return (
    <section aria-labelledby={titleId} className={classNames("ui-drawer-sub-view", className)}>
      <OverlayHeader title={title} description={description} headingId={titleId} actions={actions} onClose={onClose}
        leading={<Button disabled={backDisabled} icon={<ArrowLeft />} onClick={onBack} ref={back} variant="quiet">返回</Button>} />
      <OverlayBody>{children}</OverlayBody>
      {footer != null && footer !== false && <OverlayFooter>{footer}</OverlayFooter>}
    </section>
  );
}

type PresentDialogProps = Pick<DialogProps, "motion" | "onExitComplete"> & { open?: boolean };

/** Keep this boundary mounted around a conditional dialog or forwarding wrapper. */
export function DialogPresence({ children }: { children: ReactElement<PresentDialogProps> | null | false | undefined }) {
  const incoming = children || null;
  const [snapshot, setSnapshot] = useState({ incoming, retained: incoming });
  if (snapshot.incoming !== incoming) {
    setSnapshot({ incoming, retained: incoming ?? snapshot.retained });
  }
  const child = incoming ?? snapshot.retained;
  if (!child) return null;
  return cloneElement(child, {
    motion: "smooth",
    open: Boolean(incoming) && child.props.open !== false,
    onExitComplete: () => {
      child.props.onExitComplete?.();
      setSnapshot((current) => current.incoming ? current : { ...current, retained: null });
    },
  });
}
