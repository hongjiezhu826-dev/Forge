import type { ReactElement } from "react";

const filingRecords = [
  {
    href: "https://beian.miit.gov.cn/#/Integrated/index",
    icon: "https://ywtb.mps.gov.cn/authservice/images/foot-icp.png",
    label: "网站备案信息",
  },
  {
    href: "https://beian.mps.gov.cn/#/query/webSearch",
    icon: "https://ywtb.mps.gov.cn/authservice/images/foot-ga.png",
    label: "公安备案信息",
  },
] as const;

export function SiteCompliance({ className }: { className?: string }): ReactElement {
  const classes = ["site-compliance", className].filter(Boolean).join(" ");
  return (
    <div aria-label="网站备案信息" className={classes} role="note">
      <div className="site-compliance__links">
        {filingRecords.map((record) => (
          <a
            className="site-compliance__link"
            href={record.href}
            key={record.href}
            rel="noopener noreferrer"
            target="_blank"
          >
            {/* The filing authority requires these tiny official badges to use their exact public image URLs. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img alt="" height="12" src={record.icon} width="12" />
            <span>{record.label}</span>
          </a>
        ))}
      </div>
    </div>
  );
}
