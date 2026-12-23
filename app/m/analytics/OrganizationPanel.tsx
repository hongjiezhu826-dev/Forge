"use client";
import Link from "next/link";
import { useState } from "react";
import { ChevronRight } from "lucide-react";
import { MobileChip, MobileRowButton } from "../../components/ui/mobile/MobilePrimitives";
import { MobileSheet } from "../../components/ui/mobile/MobileSheet";

export type CertificationCenter = {
  name: string; passed: number; results: Record<string, number>;
  people: { id: string; name: string; position: string; status: string }[];
};
export function OrganizationPanel({ centers, scopeLabel }: { centers: CertificationCenter[]; scopeLabel: string }) {
  const [selected, setSelected] = useState("");
  const [detail, setDetail] = useState<CertificationCenter | null>(null);
  const visible = centers.filter(c => !selected || c.name === selected);
  const total = visible.reduce((n, c) => n + c.people.length, 0);
  const passed = visible.reduce((n, c) => n + c.passed, 0);
  return <>
    {centers.length > 1 && <div className="m-chip-strip" role="group" aria-label="中心筛选"><MobileChip active={!selected} onClick={() => setSelected("")}>全部</MobileChip>
      {centers.map(c => <MobileChip active={selected === c.name} key={c.name} onClick={() => setSelected(c.name)}>{c.name}</MobileChip>)}</div>}
    <section className="m-card m-ax-card">
      <h2 className="m-ax-kicker">{scopeLabel} · 认证结构</h2>
      <div className="m-ax-between"><span><strong className="m-ax-number">{passed}</strong><small> / {total} 人</small></span>
        <span className="m-badge m-badge--positive">{total ? Math.round(passed / total * 100) + "%" : "—"} 已认证</span></div>
    </section>
    <section className="m-card m-ax-centers">{visible.map(c => <MobileRowButton key={c.name} className="m-ax-center" onClick={() => setDetail(c)}>
      <span><b>{c.name}</b><small>{Object.entries(c.results).map(([label, n]) => label + " " + n).join(" · ")}</small></span>
      <span className="m-badge">{c.people.length} 人</span><ChevronRight size={15}/>
    </MobileRowButton>)}{!visible.length && <p className="m-ax-note">当前范围暂无在岗员工档案。</p>}</section>
    <MobileSheet title={detail?.name || "中心资格"} open={detail !== null} onClose={() => setDetail(null)}>
      {detail && <div className="m-certification-sheet"><p>范围内 {detail.people.length} 人 · {Object.entries(detail.results).map(([label, n]) => label + " " + n).join(" · ")}</p>
        {detail.people.map(p => <Link key={p.id} href={"/m/org?employeeId=" + encodeURIComponent(p.id)}>
          <span><b>{p.name}</b><small>{p.position}</small></span><span className="m-badge">{p.status}</span><ChevronRight size={15}/></Link>)}</div>}
    </MobileSheet>
  </>;
}
