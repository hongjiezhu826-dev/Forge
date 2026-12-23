"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition, type ReactNode } from "react";
import { Info, Search } from "lucide-react";
import { MobileScrollShell } from "../../components/ui/mobile/MobileScrollShell";
import { MobileSheet } from "../../components/ui/mobile/MobileSheet";
import { MobileIconButton } from "../../components/ui/mobile/MobilePrimitives";
import { SegmentedControl } from "../../components/ui/mobile/SegmentedControl";

const orgTabs = [
  { value: "roster", label: "员工" }, { value: "probation", label: "试用" },
  { value: "qualification", label: "资格" }, { value: "talent", label: "地图" },
] as const;

export function MobileSectionFrame({ analyticsTabs, canSearch, section, children }: {
  analyticsTabs?: { value: string; label: string }[]; canSearch?: boolean; section: string; children: ReactNode;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [info, setInfo] = useState(false);
  const analytics = analyticsTabs !== undefined;
  const options = analyticsTabs ?? orgTabs;
  const route = analytics ? "/m/analytics" : "/m/org";
  return <MobileScrollShell title={analytics ? "数据洞察" : "组织与人才"}
    className={analytics ? "m-insights-page" : "m-org-page"}
    headerRight={analytics ? options.length > 0 && <MobileIconButton aria-label="查看指标口径" onClick={() => setInfo(true)}><Info size={19}/></MobileIconButton> :
      canSearch && section !== "roster" && <MobileIconButton aria-label="员工搜索" onClick={() => router.push("/m/org?search=1")}>
        <Search size={18} />
      </MobileIconButton>}>
    <SegmentedControl<string> options={options} value={section} ariaLabel={analytics ? "洞察页签" : "人才页签"}
      onChange={value => startTransition(() => router.push(route + (value === options[0].value ? "" : "?section=" + value), { scroll: false }))}/>
    <div className="m-section-content" role={options.length ? "tabpanel" : undefined} aria-label={options.find(o => o.value === section)?.label} aria-busy={pending}>{children}</div>
    {analytics && options.length > 0 && <MobileSheet title="指标口径" open={info} onClose={() => setInfo(false)}>
      {options.some(o => o.value === "pay") && <p>薪资按人民币汇总。优先采用档案当前月薪，缺少当前月薪时，取完整登记的固定薪资与绩效薪资之和。人数统计在岗和试用期员工。月度趋势按现有员工的入职月份回溯。</p>}
      {options.some(o => o.value === "funnel") && <p>招聘邮箱按收件日期归集，招聘申请按创建日期归集。</p>}
      <p>资格统计采用可见员工档案登记的认证结果。</p>
    </MobileSheet>}
  </MobileScrollShell>;
}
