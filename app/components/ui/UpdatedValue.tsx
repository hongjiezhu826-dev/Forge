"use client";

import { useLayoutEffect, useRef, type HTMLAttributes } from "react";
import { useSiteMotion } from "./Motion";

type UpdatedValueProps = HTMLAttributes<HTMLSpanElement> & { value: string | number | null };

/** Animate only a changed value. Initial rows and the surrounding text keep their positions. */
export function UpdatedValue({ value, children, ...attributes }: UpdatedValueProps) {
  const previous = useRef(value);
  const node = useRef<HTMLSpanElement>(null);
  const { enabled, reducedMotion, getInputMode } = useSiteMotion();
  useLayoutEffect(() => {
    const changed = previous.current !== value;
    previous.current = value;
    if (!changed || !enabled || reducedMotion || getInputMode() === "keyboard" || !node.current?.animate) return;
    const animation = node.current.animate([
      { opacity: 0.45, transform: "translateY(5px)" },
      { opacity: 1, transform: "translateY(0)" },
    ], { duration: 220, easing: "cubic-bezier(0.23, 1, 0.32, 1)" });
    return () => animation.cancel();
  }, [value, enabled, reducedMotion, getInputMode]);
  return <span {...attributes} ref={node}>{children}</span>;
}
