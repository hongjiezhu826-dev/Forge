"use client";
import { useMemo, useState } from "react";
import type { buildMonthlyPayroll } from "../../../lib/mobile/orgPayrollMetrics";
import { DrumBalanceCard } from "../../components/ui/mobile/DrumBalanceCard";
import { MobileButton } from "../../components/ui/mobile/MobilePrimitives";

const money = new Intl.NumberFormat("zh-CN", { style: "currency", currency: "CNY" });
export function PayrollPanel({ data, scopeLabel }: { data: ReturnType<typeof buildMonthlyPayroll>; scopeLabel: string }) {
  const { salary, periods, missingHireDate } = data;
  const [month, setMonth] = useState(periods[2].series.id);
  const [play, setPlay] = useState(false);
  const series = useMemo(() => periods.map(p => p.series), [periods]);
  const current = periods.find(p => p.series.id === month) ?? periods[2];
  const total = current.series.points.at(-1)!.value;
  return <>
    <DrumBalanceCard title={salary ? "标准月薪总盘" : "在岗人数趋势"}
      initialSeriesId={periods[2].series.id} onSeriesChange={setMonth} series={series} autoCycle={play}/>
    <section className="m-card m-ax-card">
      <h2 className="m-ax-kicker">{month} · {current.headcount} 人 · 各中心{salary ? "标准月薪" : "人数"}占比</h2>
      {current.centers.map(c => <div className="m-tile m-ax-tile" key={c.name}>
        <div><b>{c.name}</b><small>{c.count} 人 · {salary ? money.format(c.value) : "在岗"}</small></div>
        <span className="m-badge">{total ? Math.round(c.value / total * 100) + "%" : "—"}</span>
      </div>)}
      {!current.centers.length && <p className="m-ax-note">所选月份暂无可统计的在岗档案。</p>}
    </section>
    <section className="m-card m-ax-card">
      <div className="m-ax-between"><h2>取数口径</h2>
        <MobileButton variant="quiet" size="sm" aria-pressed={play} onClick={() => setPlay(!play)}>{play ? "暂停轮播" : "自动轮播"}</MobileButton>
      </div>
      <p className="m-ax-note">{scopeLabel}范围内，在岗和试用期员工按入职月回溯。{salary && `当前月薪缺失时，取完整登记的固薪与绩效之和。人民币月薪已录 ${current.recorded}/${current.headcount} 人。`}{missingHireDate > 0 && `${missingHireDate} 份档案缺少入职日期，未计入月度趋势。`}</p>
    </section>
  </>;
}
