"use client";
import { useState, type ReactNode } from "react";
import { OrgAvatar } from "./OrgAvatar";
import { ChevronRight } from "lucide-react";
import { MobileRowButton } from "../../components/ui/mobile/MobilePrimitives";
import { MobileSheet } from "../../components/ui/mobile/MobileSheet";

export function DetailRow({ title, subtitle, badge, children, footer, footline, avatar }: {
  title: string; subtitle: string; badge: string; children: ReactNode; footer?: ReactNode; footline?: string; avatar?: { id: string; name: string };
}) {
  const [open, setOpen] = useState(false);
  return <><MobileRowButton className={footline ? "m-card m-org-case" : "m-org-row"} onClick={() => setOpen(true)}>
    <span className="m-org-detail-head">{avatar && <OrgAvatar {...avatar}/>}
      <span className="m-org-row-copy"><b>{title}</b><small>{subtitle}</small></span>
      <span className="m-badge">{badge}</span><ChevronRight size={15}/></span>
    {footline && <span className="m-tile m-org-case-next">{footline}</span>}
  </MobileRowButton><MobileSheet title={title} subtitle={subtitle} onClose={() => setOpen(false)} open={open} footer={footer}>
    <div className="m-org-sheet-content">{children}</div></MobileSheet></>;
}
