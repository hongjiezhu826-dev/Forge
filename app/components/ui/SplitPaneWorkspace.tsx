import type { CSSProperties, ReactNode } from "react";

type SplitPaneWorkspaceProps = {
  sidebarHeader?: ReactNode;
  sidebar: ReactNode;
  sidebarFooter?: ReactNode;
  detail: ReactNode;
  sidebarWidth?: number | string;
  className?: string;
};

export function SplitPaneWorkspace({ sidebarHeader, sidebar, sidebarFooter, detail, sidebarWidth, className }: SplitPaneWorkspaceProps) {
  const width = typeof sidebarWidth === "number" ? `${sidebarWidth}px` : sidebarWidth;
  const style = width === undefined ? undefined : { "--split-pane-sidebar-width": width } as CSSProperties;
  return (
    <div className={["ui-split-pane", className].filter(Boolean).join(" ")} style={style}>
      <div className="ui-split-pane__sidebar">
        {sidebarHeader != null && <div className="ui-split-pane__sidebar-header">{sidebarHeader}</div>}
        <div className="ui-split-pane__list">{sidebar}</div>
        {sidebarFooter != null && <div className="ui-split-pane__sidebar-footer">{sidebarFooter}</div>}
      </div>
      <div className="ui-split-pane__detail">{detail}</div>
    </div>
  );
}
