import { useState } from "react";
import type { FormalQualificationSource } from "../../../db/employee/types";
import { Drawer, OverlayBody, OverlayHeader } from "../../components/ui/Dialog";

export function FormalReviewPreview({ employeeName, source, href }: { employeeName: string; source: FormalQualificationSource; href: string }) {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  return <>
    <a href={href} aria-haspopup="dialog" onClick={event => {
      if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      setOpen(true);
    }}>查看正式评审记录</a>
    <Drawer size="wide" open={open} onClose={close} ariaLabel="正式评审记录" className="employee-review-preview">
      <OverlayHeader title="正式评审记录" deepLinkHref={href} onClose={close} />
      <OverlayBody>
        <h3>{employeeName} · {source.targetLevel}</h3>
        <dl className="employee-review-facts">
          <div><dt>正式结论</dt><dd>{source.decision === "pass" ? "通过" : "未通过"}</dd></div>
          <div><dt>确认时间</dt><dd><time dateTime={source.decidedAt}>{new Date(source.decidedAt).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai", hour12: false })}</time></dd></div>
          <div><dt>已发布标准</dt><dd>{source.standardVersion}</dd></div>
        </dl>
      </OverlayBody>
    </Drawer>
  </>;
}
