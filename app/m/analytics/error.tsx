"use client";
import { MobileScrollShell } from "../../components/ui/mobile/MobileScrollShell";
import { MobileButton } from "../../components/ui/mobile/MobilePrimitives";

export default function AnalyticsError({ reset }: { reset: () => void }) {
  return <MobileScrollShell title="数据洞察"><section className="m-card">
    <p role="alert">统计数据读取失败。</p><MobileButton onClick={reset}>重新加载</MobileButton>
  </section></MobileScrollShell>;
}
