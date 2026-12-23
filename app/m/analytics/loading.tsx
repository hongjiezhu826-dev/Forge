import { MobileScrollShell } from "../../components/ui/mobile/MobileScrollShell";

export default function Loading() {
  return <MobileScrollShell title="数据洞察"><p className="m-card" role="status">正在读取统计数据…</p></MobileScrollShell>;
}
