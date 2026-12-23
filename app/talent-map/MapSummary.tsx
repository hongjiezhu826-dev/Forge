import { AlertTriangle, BriefcaseBusiness, ShieldCheck, TrendingUp } from "lucide-react";
import { useId } from "react";
import { roleRisk, rosterViewLabels, type RosterView, type SuccessionLists } from "./successionMetrics";
import { CardButton } from "../components/ui/CardButton";
import { OdometerNumber, SpotlightCard } from "../components/ui/motion/primitives";


export function MapSummary({ lists, view, onSelect }: {
  lists: SuccessionLists; view: RosterView | undefined; onSelect: (view: RosterView | undefined) => void;
}) {
  const id = useId();
  const { all, mature } = lists;
  const pending = all.filter(role => roleRisk(role) === "unknown").length;
  const cards = [
    { key: "all", value: all.length, unit: "个岗位", note: `覆盖 ${new Set(all.map(role => role.centerId)).size} 个中心 · 待盘点 ${pending} 岗`, icon: BriefcaseBusiness },
    { key: "no-successors", value: lists["no-successors"].length, unit: "个岗位", note: "已盘点，暂无成熟后备或高潜人才", icon: AlertTriangle },
    { key: "mature", value: all.length ? Math.round(mature.length / all.length * 100) : "—", unit: all.length ? "%" : "",
      note: all.length ? `${mature.length} / ${all.length} 个已定义岗位有成熟后备` : "暂无可统计岗位", icon: ShieldCheck },
    { key: "high-potential", value: lists["high-potential"].length, unit: "人", note: "", icon: TrendingUp },
  ] as const;
  return <section className="tc-map-kpis ui-kpi-strip" aria-label="人才地图关键指标">{cards.map(({ key, value, unit, note, icon: Icon }, index) =>
    <SpotlightCard key={key} className="tc-map-kpi-shell" staggerIndex={index}>
      <CardButton className="tc-map-kpi"
        aria-label={rosterViewLabels[key]} aria-describedby={`${id}${key}-value ${id}${key}-note`} aria-pressed={view === key}
        onClick={() => onSelect(view === key ? undefined : key)}>
        <span className="tc-map-kpi-label">{rosterViewLabels[key]}<Icon size={16} aria-hidden="true" /></span>
        <span className="tc-map-kpi-value" id={`${id}${key}-value`}><strong>{typeof value === "number" ? <OdometerNumber value={value} /> : value}</strong>{unit && <small>{unit}</small>}</span>
        <span className="tc-map-kpi-note" id={`${id}${key}-note`}>{note}</span>
      </CardButton>
    </SpotlightCard>)}</section>;
}
