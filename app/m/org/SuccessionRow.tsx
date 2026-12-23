"use client";
import { useRef, useState } from "react";
import { ChevronRight } from "lucide-react";
import { ToneBadge } from "../../../vendor/tone/ui/badge";
import { PersonAvatar } from "../../components/ui/PersonAvatar";
import { mapFetch } from "../../talent-map/client";
import { successionGroups, successionGroupKeys, type SuccessionRosterView } from "../../../lib/talent/successionRoster";
import { MobileButton, MobileRowButton } from "../../components/ui/mobile/MobilePrimitives";
import { MobileSheet } from "../../components/ui/mobile/MobileSheet";

export function SuccessionRow({ roleId, title, department, count }: { roleId: string; title: string; department: string; count?: number }) {
  const request = useRef<AbortController | null>(null);
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<SuccessionRosterView | null>(null);
  const [error, setError] = useState(false);
  async function load() {
    const controller = new AbortController();
    request.current = controller;
    setOpen(true); setError(false); setData(null);
    try {
      const result = await mapFetch<SuccessionRosterView>("/api/talent-map/succession?roleId=" + encodeURIComponent(roleId), undefined, controller.signal);
      if (!controller.signal.aborted) setData(result);
    } catch {
      if (!controller.signal.aborted) setError(true);
    }
  }
  return <><MobileRowButton className="m-org-row" onClick={() => void load()}>
    <span className="m-org-row-copy"><b>{title}</b><small>{department}</small></span><ToneBadge>{count === undefined ? "待盘点" : "后备 " + count + " 人"}</ToneBadge><ChevronRight size={15}/>
  </MobileRowButton><MobileSheet title={title} subtitle={department} open={open} onClose={() => { request.current?.abort(); setOpen(false); }}>
    {error ? <><p>继任梯队加载失败。</p><MobileButton onClick={() => void load()}>重新加载</MobileButton></> : data ?
      data.roster ? <div className="m-org-succession">
        {data.recordedAt && <time dateTime={data.recordedAt}>登记于 {new Date(data.recordedAt).toLocaleDateString("zh-CN", { timeZone: "Asia/Shanghai" })}</time>}
        {successionGroupKeys.map(key => {
          const members = data.roster![key].filter(person => person.status === "active");
          return <section key={key}>
            <h3>{successionGroups[key]} <ToneBadge>{members.length}</ToneBadge></h3>
            {members.map(person => <div className="m-org-member" key={person.id}>
              <PersonAvatar name={person.name} size="sm" />
              <div><strong>{person.name}</strong><small>{[person.position, person.department].filter(Boolean).join(" · ")}</small></div>
            </div>)}
            {!members.length && <p>暂无人员</p>}
          </section>;
        })}
      </div> : <p>该岗位待盘点。</p> :
      <p role="status">正在读取继任梯队…</p>}
  </MobileSheet></>;
}
