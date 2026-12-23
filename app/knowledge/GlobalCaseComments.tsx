"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { usePathname } from "next/navigation";

import { CaseComments } from "./CaseComments";

type Target = { id: string; element: Element };

export function GlobalCaseComments() {
  const pathname = usePathname();
  const [targets, setTargets] = useState<Target[]>([]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (pathname !== "/knowledge") {
        setTargets([]);
        return;
      }
      const section = [...document.querySelectorAll(".knowledge-section")].find(
        (element) => element.querySelector("h2")?.textContent?.includes("案例库"),
      );
      if (!section) {
        setTargets([]);
        return;
      }
      setTargets(
        [...section.querySelectorAll(".knowledge-card")]
          .map((element) => ({
            id: element.querySelector("header span")?.textContent?.trim() ?? "",
            element,
          }))
          .filter((target) => Boolean(target.id)),
      );
    }, 0);
    return () => window.clearTimeout(timer);
  }, [pathname]);

  return (
    <>
      {targets.map((target) =>
        createPortal(
          <CaseComments knowledgeId={target.id} />,
          target.element,
          target.id,
        ),
      )}
    </>
  );
}
