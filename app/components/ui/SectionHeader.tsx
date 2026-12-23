import { createElement, type HTMLAttributes, type ReactNode } from "react";

export type SectionHeaderProps = Omit<HTMLAttributes<HTMLElement>, "title"> & {
  actions?: ReactNode;
  description?: ReactNode;
  eyebrow?: ReactNode;
  headingLevel?: 2 | 3 | 4;
  index?: ReactNode;
  title: ReactNode;
};

export function SectionHeader({
  actions,
  className,
  description,
  eyebrow,
  headingLevel = 2,
  index,
  title,
  ...props
}: SectionHeaderProps) {
  return (
    <header {...props} className={["ui-section-header", className].filter(Boolean).join(" ")}>
      {index && <span aria-hidden="true" className="ui-section-header__index">{index}</span>}
      <div className="ui-section-header__copy">
        {eyebrow && <p className="ui-section-header__eyebrow">{eyebrow}</p>}
        {createElement(`h${headingLevel}`, { className: "ui-section-header__title" }, title)}
        {description && <div className="ui-section-header__description">{description}</div>}
      </div>
      {actions && <div className="ui-section-header__actions">{actions}</div>}
    </header>
  );
}
