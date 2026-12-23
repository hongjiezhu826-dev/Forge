import type { HTMLAttributes, ReactNode } from "react";

export type ActionBarProps = HTMLAttributes<HTMLDivElement> & {
  label?: string;
  leading?: ReactNode;
  danger?: ReactNode;
  overflow?: ReactNode;
  primary?: ReactNode;
  secondary?: ReactNode;
  surface?: "toolbar" | "footer" | "inline";
};

export function ActionBar({
  children, className, danger, label, leading, overflow, primary, secondary, surface = "toolbar", ...props
}: ActionBarProps) {
  return (
    <div {...props} aria-label={label} className={["ui-action-bar", className].filter(Boolean).join(" ")}
      data-surface={surface} role={surface === "toolbar" ? "toolbar" : label ? "group" : undefined}>
      {danger != null && <div className="ui-action-bar__danger">{danger}</div>}
      {leading && <div className="ui-action-bar__leading">{leading}</div>}
      <div className="ui-action-bar__actions">{overflow}{children}{secondary}{primary}</div>
    </div>
  );
}
