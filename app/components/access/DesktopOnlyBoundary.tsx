import type { ReactNode } from 'react';

// Keep the established layout wrapper without unmounting drafts on resize.
export function DesktopOnlyBoundary({ children }: { children: ReactNode }) {
  return <div className="desktop-product">{children}</div>;
}
