"use client";

import type { CaseEvent } from "../../../lib/probation/types";
import { MobileButton } from "../../components/ui/mobile/MobilePrimitives";
import { CaseTimeline } from "../../probation/CaseTimeline";
import { casePath, useResource } from "../../probation/shared";

export function ProbationHistory({ caseId }: { caseId: string }) {
  const history = useResource<{ events: CaseEvent[] }>(casePath(caseId) + "/history");
  return <section aria-label="办理记录">
    <h3>办理记录</h3>
    {history.error ? <div role="alert">{history.error} <MobileButton onClick={history.refresh}>重试</MobileButton></div>
      : history.data ? <CaseTimeline caseId={caseId} events={history.data.events} /> : <p role="status">正在读取办理记录…</p>}
  </section>;
}
