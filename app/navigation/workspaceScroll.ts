export type WorkspaceSectionId = "project-workspace" | "professional-workspace";

export function scrollElementIntoView(
  target: HTMLElement | null,
  options: ScrollIntoViewOptions,
) {
  if (!target || typeof target.scrollIntoView !== "function") return false;
  target.scrollIntoView(options);
  return true;
}

function exactSectionTop(target: HTMLElement) {
  const headerHeight = document.querySelector(".home-header")?.getBoundingClientRect().height ?? 0;
  return Math.max(0, Math.round(window.scrollY + target.getBoundingClientRect().top - headerHeight));
}

function correctWorkspaceLanding(target: HTMLElement) {
  if (!target.isConnected) return;
  const top = exactSectionTop(target);
  if (Math.abs(top - window.scrollY) <= 1) return;
  window.scrollTo({
    behavior: "auto",
    top,
  });
}

export function scrollToWorkspaceSection(
  sectionId: WorkspaceSectionId,
  behavior: ScrollBehavior = "smooth",
) {
  const target = document.getElementById(sectionId);
  if (!target) return false;

  window.scrollTo({ behavior, top: exactSectionTop(target) });

  // Fonts, entrance motion and restored state can all settle after the first
  // browser anchor calculation. Re-measure the actual section edge instead of
  // relying on a stale document offset.
  const firstCorrection = window.setTimeout(
    () => correctWorkspaceLanding(target),
    behavior === "smooth" ? 650 : 0,
  );
  const finalCorrection = window.setTimeout(
    () => correctWorkspaceLanding(target),
    behavior === "smooth" ? 1_100 : 450,
  );
  void document.fonts?.ready.then(() => {
    window.setTimeout(() => correctWorkspaceLanding(target), behavior === "smooth" ? 650 : 0);
  });

  return { firstCorrection, finalCorrection };
}
