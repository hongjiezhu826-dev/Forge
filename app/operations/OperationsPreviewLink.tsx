"use client";

import Link from "next/link";
import { lazy, Suspense, type ReactNode } from "react";
import { DialogPresence, Drawer, OverlayBody, OverlayHeader } from "../components/ui/Dialog";
import { useOverlayQueryParam } from "../../lib/client/useOverlayQueryParam";
import "./operations.css";

const OperationsWorkspace = lazy(() => import("./OperationsWorkspace").then(module => ({ default: module.OperationsWorkspace })));

export function OperationsPreviewLink({ children, href, title, tab, focus = "", className, onRestore }: {
  children: ReactNode; href: string; title: string; tab: "templates" | "trash";
  focus?: string; className?: string; onRestore?: () => Promise<void>;
}) {
  const preview = useOverlayQueryParam("preview");
  if (tab === "templates") return null;
  return <>
    <Link href={href} className={className} onClick={event => {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      preview.open(href);
    }}>{children}</Link>
    <DialogPresence>{preview.value === href && <Drawer open size="md" ariaLabel={title} className="ops-preview-drawer" onClose={preview.close}>
      <OverlayHeader title={title} deepLinkHref={href} onClose={preview.close} />
      <OverlayBody><Suspense fallback={<p role="status">正在读取记录…</p>}>
        <OperationsWorkspace onRestore={onRestore} embedded initialTab={tab} initialFocus={focus} />
      </Suspense></OverlayBody>
    </Drawer>}</DialogPresence>
  </>;
}
