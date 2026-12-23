"use client";

import type { ReactNode } from "react";
import MotionLink from "../components/ui/MotionLink";
import { DialogPresence, Drawer, OverlayBody, OverlayHeader } from "../components/ui/Dialog";
import { useOverlayQueryParam } from "../../lib/client/useOverlayQueryParam";

export function TodayPreviewLink({ href, title, children, detail, size = "md" }: {
  href: string; title: string; children: ReactNode; detail: ReactNode; size?: "md" | "wide";
}) {
  const preview = useOverlayQueryParam("preview");
  return <>
    <MotionLink className="today-project-open tone-focus" href={href} title={"继续项目 · " + title} aria-label={"继续项目 · " + title} onClick={event => {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      preview.open(href);
    }}>{children}</MotionLink>
    <DialogPresence>{preview.value === href && <Drawer open size={size} ariaLabel={title} className="today-preview" onClose={preview.close}>
      <OverlayHeader title="项目详情" deepLinkHref={href} onClose={preview.close} />
      <OverlayBody>
        <h2 className="today-preview-name">{title}</h2>
        {detail}
      </OverlayBody>
    </Drawer>}</DialogPresence>
  </>;
}
