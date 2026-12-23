"use client";
import { ChoiceSelect } from "../../components/ui/ChoiceSelect";
import { useRouter } from "next/navigation";

export function FunnelPositionSelect({ choices, value }: { choices: { key: string; label: string }[]; value: string }) {
  const router = useRouter();
  return <ChoiceSelect aria-label="漏斗岗位" value={value} searchable searchPlaceholder="搜索岗位或部门"
    options={[{ value: "", label: "全部岗位" }, ...choices.map(item => ({ value: item.key, label: item.label }))]}
    onValueChange={position => {
      const query = new URLSearchParams({ section: "funnel" });
      if (position) query.set("position", position);
      router.replace("/m/analytics?" + query, { scroll: false });
    }} />;
}
