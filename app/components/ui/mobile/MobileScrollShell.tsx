"use client";

import type { ReactNode } from "react";
import "./mobile-interactions.css";

export type MobileScrollShellProps = {
  title: string;
  headerRight?: ReactNode;
  children: ReactNode;
  className?: string;
};

export function MobileScrollShell({ title, headerRight, children, className }: MobileScrollShellProps) {
  return (
    <div className={["m-scroll-shell", className].filter(Boolean).join(" ")}>
      <div className="m-scroll-shell__bar">
        <div className="m-scroll-shell__bar-inner">
          <h1 className="tone-display-heading m-scroll-shell__title">{title}</h1>
          {headerRight && <div className="m-scroll-shell__actions">{headerRight}</div>}
        </div>
      </div>
      <div className="m-scroll-shell__body">{children}</div>
    </div>
  );
}
