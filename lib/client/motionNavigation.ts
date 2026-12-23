import { getTransitionRegion, transitionContent, waitForNavigationCommit, type ContentTransitionOptions } from "./contentTransitions";

type DetailJourney = { from: string; to: string; key: string };
const journeys: DetailJourney[] = [];
const path = (href: string) => { const url = new URL(href, window.location.href); return url.pathname + url.search; };

function detailElement(key: string, target: boolean) {
  return [...document.querySelectorAll<HTMLElement>(target ? "[data-motion-detail-target]" : "[data-motion-detail-card]")]
    .find((element) => element.dataset.motionDetailKey === key) ?? null;
}
export function mainTransitionRegion() {
  return document.querySelector<HTMLElement>("main.ui-page-shell,main");
}

export function navigateWithMotion(
  href: string, update: () => void, motion: Pick<ContentTransitionOptions, "enabled" | "reducedMotion">,
  anchor?: HTMLAnchorElement | null, direction: 1 | -1 = 1, fromHref = window.location.href,
) {
  const from = path(fromHref), to = path(href);
  const tabs = anchor?.matches('[role="tab"]') ? anchor.closest<HTMLElement>('[role="tablist"]') : null;
  const tabLabel = tabs?.getAttribute("aria-label");
  const controls = tabs ? [...tabs.querySelectorAll<HTMLElement>('[role="tab"]')] : [];
  const tabDirection = anchor && controls.indexOf(anchor) < controls.findIndex(control => control.getAttribute("aria-selected") === "true") ? -1 : 1;
  const card = anchor?.closest<HTMLElement>("[data-motion-detail-card]");
  const key = card?.dataset.motionDetailKey;
  if (key) {
    journeys.unshift({ from, to, key });
    if (journeys.length > 20) journeys.length = 20;
  }
  const returning = journeys.find((item) => item.to === from && item.from === to);
  const forward = journeys.find((item) => item.from === from && item.to === to);
  const journey = returning ?? forward;
  const source = returning ? detailElement(returning.key, true) : card ?? (forward ? detailElement(forward.key, false) : null);
  const region = () => {
    if (journey) return detailElement(journey.key, !returning) ?? mainTransitionRegion();
    if (tabs) {
      const current = anchor?.isConnected ? anchor : [...document.querySelectorAll<HTMLElement>('[role="tablist"]')].find(list => list.getAttribute("aria-label") === tabLabel);
      if (current) return getTransitionRegion(current, "tab") ?? mainTransitionRegion();
    }
    return mainTransitionRegion();
  };
  const title = source?.querySelector<HTMLElement>("[data-motion-title],h1,h2,h3,b") ?? null;
  const committed = waitForNavigationCommit(href);
  transitionContent({
    kind: source ? "detail" : tabs ? "tab" : "route", direction: tabs ? tabDirection : returning ? -1 : forward ? 1 : direction,
    source, title, region, ...motion,
    update: () => { update(); return committed; },
  });
}
