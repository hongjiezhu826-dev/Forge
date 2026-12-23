"use client";
import { MobileScrollShell } from "../../components/ui/mobile/MobileScrollShell";
import { MobileButton } from "../../components/ui/mobile/MobilePrimitives";

export default function OrgError({ reset }: { reset: () => void }) {
  return <MobileScrollShell title="组织与人才"><section className="m-card">
    <p role="alert">员工与人才数据读取失败。</p><MobileButton onClick={reset}>重新加载</MobileButton>
  </section></MobileScrollShell>;
}
