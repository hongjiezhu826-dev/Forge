import { type ReactNode } from "react";

import { SectionHeader } from "../components/ui/SectionHeader";

type QualificationPageTitleProps = {
  actions?: ReactNode;
  code: string;
  description?: ReactNode;
  title: ReactNode;
};

export function QualificationPageTitle({
  actions,
  code,
  description,
  title,
}: QualificationPageTitleProps) {
  return (
    <SectionHeader
      actions={actions}
      className="q-page-title"
      description={description}
      title={<span id={`q-page-title-${code}`}>{title}</span>}
    />
  );
}
