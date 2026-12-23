"use client";

import { useState } from "react";
import { ArrowRight, ArrowUpRight } from "lucide-react";
import { ToneCard } from "../../vendor/tone/ui/card";
import { Button, ButtonLink } from "../components/ui/Button";
import { DialogPresence, Drawer, OverlayBody, OverlayHeader } from "../components/ui/Dialog";
import { HoverTrackList } from "../components/ui/motion/primitives";
import MotionLink from "../components/ui/MotionLink";
import { businessClock } from "../projects/taskDeadline";
import "./agenda.css";

export type AgendaEntry = {
  key: string;
  at: number;
  title: string;
  detail: string;
  href: string;
  onOpen?: () => void;
};

export function Timeline({ entries }: { entries: AgendaEntry[] }) {
  return <HoverTrackList className="today-timeline" itemSelector=".today-event">
    {entries.map(entry => <MotionLink key={entry.key} className="today-event tone-focus" href={entry.href} title={entry.title + " · " + entry.detail}
      aria-haspopup={entry.onOpen && "dialog"} onClick={entry.onOpen ? event => {
        if (event.button !== 0 || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
        event.preventDefault();
        entry.onOpen?.();
      } : undefined}>
      <time dateTime={new Date(entry.at).toISOString()}>{businessClock(entry.at)}</time>
      <i aria-hidden="true" />
      <span><strong>{entry.title}</strong><small>{entry.detail}</small></span>
    </MotionLink>)}
  </HoverTrackList>;
}

export function TodayAgenda({ entries, canViewInterviews }: { entries: AgendaEntry[]; canViewInterviews: boolean }) {
  const [open, setOpen] = useState(false);
  const more = entries.length > 3;
  return <ToneCard role="region" aria-labelledby="today-agenda-title" className="today-panel today-agenda">
    <header className="today-side-header">
      <h2 id="today-agenda-title">今日日程</h2>
      {!entries.length && <span className="today-no-events">暂无安排</span>}
      <div className="today-agenda-actions">
        {more && <Button size="small" variant="quiet" aria-haspopup="dialog" aria-label={"查看全部 " + entries.length + " 项日程"} onClick={() => setOpen(true)}>
          全部 {entries.length} 项 <ArrowRight size={14} aria-hidden="true" />
        </Button>}
        {canViewInterviews && <ButtonLink size="small" variant="quiet" href="/recruitment?view=interviews">
          招聘 <ArrowUpRight size={14} aria-hidden="true" />
        </ButtonLink>}
      </div>
    </header>
    {entries.length > 0 && <Timeline entries={entries.slice(0, 3)} />}
    <DialogPresence>
      {open && <Drawer open ariaLabel="今日日程" className="today-agenda-drawer" onClose={() => setOpen(false)}>
        <OverlayHeader title="今日日程" onClose={() => setOpen(false)} />
        <OverlayBody><Timeline entries={entries} /></OverlayBody>
      </Drawer>}
    </DialogPresence>
  </ToneCard>;
}
