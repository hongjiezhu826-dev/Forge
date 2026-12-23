import { ToneEmptyState } from "../../../vendor/tone/empty-state";
import type { ReactNode } from "react";

export type EmptyStateProps = {
  variant?: "empty" | "filtered" | "restricted";
  icon?: ReactNode;
  title: string;
  description?: ReactNode;
  action?: ReactNode;
};

export function EmptyState({ variant = "empty", icon, title, description, action }: EmptyStateProps) {
  return (
    <ToneEmptyState
      className="ui-empty-state"
      data-variant={variant}
      icon={icon && <span className="ui-empty-state__icon" aria-hidden="true">{icon}</span>}
      illustration={variant === "filtered" ? "search" : variant === "restricted" ? "forbidden" : "empty"}
      title={<h2>{title}</h2>}
      description={description && <div className="ui-empty-state__description">{description}</div>}
      action={action && <div className="ui-empty-state__action">{action}</div>}
    />
  );
}
