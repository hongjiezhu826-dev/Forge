"use client";

import { useEffect, useRef } from "react";
import "./site-cursor.css";

const mouseMedia = "(min-width: 768px) and (hover: hover) and (pointer: fine) and (forced-colors: none)";
const nativePicker = 'select, input:is([type="file"], [type="color"], [type="date"], [type="datetime-local"], [type="time"], [type="month"], [type="week"])';
const nativeSurface = "iframe, audio[controls], video[controls]";

// Hotspots from the 48 px entries of the supplied Soft-Pointer scheme.
const hotspots = {
  normal: [3, 3], link: [12, 4], text: [15, 15], wait: [24, 24], progress: [3, 3], unavailable: [15, 15],
  move: [15, 15], crosshair: [15, 15], help: [3, 3], "size-ns": [15, 15], "size-we": [15, 15],
  "size-nwse": [15, 15], "size-nesw": [15, 15],
} as const;
type CursorRole = keyof typeof hotspots;
type CursorAsset = { role: CursorRole; url: string; image: HTMLImageElement };
type CursorTarget = HTMLElement | SVGElement;

const cssRoles = new Map<string, CursorRole>([
  ["pointer", "link"], ["text", "text"], ["vertical-text", "text"], ["wait", "wait"], ["progress", "progress"],
  ["not-allowed", "unavailable"], ["no-drop", "unavailable"], ["move", "move"], ["grab", "move"],
  ["grabbing", "move"], ["all-scroll", "move"], ["crosshair", "crosshair"], ["cell", "crosshair"], ["help", "help"],
  ["n-resize", "size-ns"], ["s-resize", "size-ns"], ["ns-resize", "size-ns"], ["row-resize", "size-ns"],
  ["e-resize", "size-we"], ["w-resize", "size-we"], ["ew-resize", "size-we"], ["col-resize", "size-we"],
  ["nw-resize", "size-nwse"], ["se-resize", "size-nwse"], ["nwse-resize", "size-nwse"],
  ["ne-resize", "size-nesw"], ["sw-resize", "size-nesw"], ["nesw-resize", "size-nesw"],
]);

const TEXT_INPUT_TYPES = new Set(["", "text", "email", "password", "search", "tel", "url", "number"]);
const ACTION_ROLES = new Set(["button", "tab", "menuitem", "combobox", "option", "checkbox", "radio", "switch"]);
const OBSERVED_TAGS = new Set(["BUTTON", "A", "INPUT", "TEXTAREA", "SELECT", "SUMMARY"]);

type TargetInspection = {
  native: boolean;
  role: CursorRole;
  observed: Element | null;
};

/**
 * 单遍向上扫描 DOM 树完成角色判定，零 getComputedStyle 调用、零强制样式重算。
 * 优先级：wait > progress > unavailable > inline cursor > text > move/resize > link > normal
 */
function inspectTarget(target: CursorTarget): TargetInspection {
  let hasWait = false;
  let hasProgress = false;
  let hasUnavailable = false;
  let inlineRole: CursorRole | null = null;
  let hasText = false;
  let moveOrResizeRole: CursorRole | null = null;
  let hasLink = false;
  let observed: Element | null = null;

  for (let el: Element | null = target; el && el !== document.body && el !== document.documentElement; el = el.parentElement) {
    const tag = el.tagName;
    if (tag === "IFRAME" || ((tag === "AUDIO" || tag === "VIDEO") && el.hasAttribute("controls"))) {
      return { native: true, role: "normal", observed: null };
    }

    const cls = el.classList;
    const roleAttr = el.getAttribute("role");
    const ariaDisabled = el.getAttribute("aria-disabled") === "true";
    const ariaBusy = el.getAttribute("aria-busy") === "true";
    const dataLoading = el.getAttribute("data-loading") === "true";
    const isDisabled = el.hasAttribute("disabled") || ariaDisabled || el.getAttribute("data-disabled") === "true";

    if (
      !observed &&
      (OBSERVED_TAGS.has(tag) ||
        roleAttr !== null ||
        isDisabled ||
        ariaBusy ||
        dataLoading ||
        el.hasAttribute("aria-busy") ||
        el.hasAttribute("data-loading"))
    ) {
      observed = el;
    }

    if (
      (roleAttr === "status" && cls.contains("route-loading")) ||
      (ariaDisabled && cls.contains("forge-stamp-btn")) ||
      (isDisabled && cls.contains("q-danger-button"))
    ) {
      hasWait = true;
    }
    if (ariaBusy || dataLoading) hasProgress = true;
    if (isDisabled || cls.contains("cursor-not-allowed")) hasUnavailable = true;

    if (!inlineRole && (el instanceof HTMLElement || el instanceof SVGElement)) {
      const inlineCursor = el.style.cursor;
      if (inlineCursor && inlineCursor !== "none") {
        inlineRole = cssRoles.get(inlineCursor) ?? null;
      }
    }

    if (!hasText) {
      if (tag === "TEXTAREA") {
        hasText = true;
      } else if (tag === "INPUT") {
        const type = (el.getAttribute("type") ?? "").toLowerCase();
        if (TEXT_INPUT_TYPES.has(type)) hasText = true;
      } else {
        const editable = el.getAttribute("contenteditable");
        if (editable !== null && editable !== "false") hasText = true;
      }
    }

    if (!moveOrResizeRole) {
      if (
        el.getAttribute("draggable") === "true" ||
        roleAttr === "slider" ||
        cls.contains("cursor-grab") ||
        cls.contains("cursor-grabbing") ||
        cls.contains("cursor-move") ||
        cls.contains("q-standard-drag-handle") ||
        cls.contains("project-objective-drag") ||
        cls.contains("stakeholder-bubble") ||
        (cls.contains("tm-skill-radar-vertex") &&
          (el.getAttribute("data-editable") === "true" || el.getAttribute("data-dragging") === "true"))
      ) {
        moveOrResizeRole = "move";
      } else if (cls.contains("cursor-ew-resize") || cls.contains("cursor-col-resize")) {
        moveOrResizeRole = "size-we";
      } else if (cls.contains("cursor-ns-resize") || cls.contains("cursor-row-resize")) {
        moveOrResizeRole = "size-ns";
      }
    }

    if (!hasLink) {
      if (
        (tag === "A" && el.hasAttribute("href")) ||
        tag === "BUTTON" ||
        tag === "SUMMARY" ||
        tag === "SELECT" ||
        (tag === "LABEL" && el.hasAttribute("for")) ||
        (roleAttr !== null && ACTION_ROLES.has(roleAttr)) ||
        cls.contains("cursor-pointer") ||
        cls.contains("ta-dispatch-row") ||
        cls.contains("administration-item-row") ||
        cls.contains("administration-item-name")
      ) {
        hasLink = true;
      }
    }
  }

  let role: CursorRole = "normal";
  if (hasWait) role = "wait";
  else if (hasProgress) role = "progress";
  else if (hasUnavailable) role = "unavailable";
  else if (inlineRole) role = inlineRole;
  else if (hasText) role = "text";
  else if (moveOrResizeRole) role = moveOrResizeRole;
  else if (hasLink) role = "link";

  return { native: false, role, observed };
}

export function SiteCursor() {
  const cursor = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const layer = cursor.current;
    if (!layer) return;
    const root = document.documentElement;
    const media = window.matchMedia(mouseMedia);
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const listeners = new AbortController();
    const options = { capture: true, passive: true, signal: listeners.signal };
    const assets = new Map<string, CursorAsset>();

    let hovered: CursorTarget | null = null;
    let observedNode: Element | null = null;
    let inlineRestore: (() => void) | undefined;
    let role: CursorRole = "normal";
    let visible: CursorAsset | undefined;
    let active = false;
    let nativeDrag = false;
    let mouseX = 0;
    let mouseY = 0;
    let frame: number | undefined;
    let scrollTimer: number | undefined;
    let pendingTarget: EventTarget | null = null;
    let pendingRefresh = false;

    const cancelFrame = () => {
      if (frame !== undefined) window.cancelAnimationFrame(frame);
      frame = undefined;
      if (scrollTimer !== undefined) window.clearTimeout(scrollTimer);
      scrollTimer = undefined;
      pendingTarget = null;
      pendingRefresh = false;
    };

    const hitTarget = () => document.elementFromPoint(mouseX, mouseY);

    const applyPosition = () => {
      if (!visible) return;
      const [hotX, hotY] = hotspots[visible.role];
      layer.style.transform = `translate3d(${mouseX - hotX}px, ${mouseY - hotY}px, 0)`;
    };

    const clearInlineCursor = () => {
      inlineRestore?.();
      inlineRestore = undefined;
    };

    const hide = () => {
      cancelFrame();
      if (observedNode) {
        stateObserver.disconnect();
        observedNode = null;
      }
      clearInlineCursor();
      hovered = null;
      if (active) {
        delete root.dataset.forgePointerActive;
        active = false;
      }
      if (layer.dataset.mode !== undefined) delete layer.dataset.mode;
    };

    // Asset and button state changes must not replace a newer pointer event.
    const refreshCursor = () => {
      if (frame !== undefined) pendingRefresh = true;
      else if (hovered) scheduleFrame(hovered, true);
    };
    const stateObserver = new MutationObserver(refreshCursor);

    function getAsset(nextRole: CursorRole) {
      const url = `/cursors/gbot/${nextRole}${reducedMotion.matches ? "-still" : ""}.webp`;
      const cached = assets.get(url);
      if (cached) return cached;
      const image = new Image();
      const asset = { role: nextRole, url, image };
      assets.set(url, asset);
      image.addEventListener("load", refreshCursor, { once: true, signal: listeners.signal });
      image.src = url;
      return asset;
    }

    const showCursor = (target: EventTarget | null, refresh = false) => {
      if (!media.matches || nativeDrag || (!(target instanceof HTMLElement) && !(target instanceof SVGElement))) {
        hide();
        return;
      }

      const targetChanged = target !== hovered;
      if (targetChanged || refresh) {
        const info = inspectTarget(target);
        if (info.native) {
          hide();
          return;
        }
        if (targetChanged) {
          clearInlineCursor();
          hovered = target;
        }
        role = info.role;

        if (info.observed !== observedNode) {
          stateObserver.disconnect();
          observedNode = info.observed;
          if (observedNode) {
            stateObserver.observe(observedNode, {
              attributeFilter: ["disabled", "aria-disabled", "aria-busy", "data-loading"],
            });
          }
        }
      }

      const requested = getAsset(role);
      const image = requested.image.complete && requested.image.naturalWidth > 0 ? requested : visible;
      if (!image) return;

      // 仅当目标元素自带内联 cursor 样式时临时覆写，避免改写普通节点的 inline style
      if (!inlineRestore && target.style.cursor && target.style.cursor !== "none") {
        const previous = target.style.getPropertyValue("cursor");
        const priority = target.style.getPropertyPriority("cursor");
        target.style.setProperty("cursor", "none", priority);
        inlineRestore = () => {
          if (target.style.cursor !== "none") return;
          if (previous) target.style.setProperty("cursor", previous, priority);
          else target.style.removeProperty("cursor");
        };
      }

      if (!active) {
        root.dataset.forgePointerActive = "1";
        active = true;
      }
      if (visible !== image || !layer.style.backgroundImage) {
        layer.style.backgroundImage = `url("${image.url}")`;
      }
      visible = image;
      applyPosition();
      if (layer.dataset.mode !== image.role) layer.dataset.mode = image.role;
    };

    function scheduleFrame(target: EventTarget | null, refresh = false) {
      pendingTarget = target;
      if (refresh) pendingRefresh = true;
      if (frame !== undefined) return;
      frame = window.requestAnimationFrame(() => {
        frame = undefined;
        const nextTarget = pendingTarget;
        const shouldRefresh = pendingRefresh;
        pendingTarget = null;
        pendingRefresh = false;
        // 同元素内移动极速路径：仅更新 1 行 GPU transform，零 DOM 读取与样式重算
        if (!shouldRefresh && active && visible && nextTarget === hovered && hovered?.isConnected) {
          applyPosition();
          return;
        }
        showCursor(nextTarget instanceof Element && nextTarget.isConnected ? nextTarget : hitTarget(), shouldRefresh);
      });
    }

    const follow = (event: PointerEvent, refresh = false) => {
      if (event.pointerType !== "mouse") {
        hide();
        return;
      }
      mouseX = event.clientX;
      mouseY = event.clientY;
      if (!refresh) {
        // Always keep the last target, even when crossing back before the next paint.
        scheduleFrame(event.target);
        return;
      }
      cancelFrame();
      showCursor(event.target, refresh);
    };

    document.addEventListener("pointermove", event => follow(event), options);
    document.addEventListener("pointerover", event => follow(event), options);
    document.addEventListener(
      "pointerout",
      event => {
        const destination = event.relatedTarget;
        if (!destination || (destination instanceof Element && destination.closest(nativeSurface))) hide();
      },
      options,
    );
    document.addEventListener(
      "pointerdown",
      event => {
        if (event.target instanceof Element && event.target.closest(nativePicker)) hide();
        else follow(event, true);
      },
      options,
    );
    document.addEventListener(
      "pointerup",
      event => {
        nativeDrag = false;
        if (!(event.target instanceof Element && event.target.closest(nativePicker))) follow(event, true);
      },
      options,
    );
    document.addEventListener("pointercancel", hide, options);
    document.addEventListener(
      "dragstart",
      () => {
        nativeDrag = true;
        hide();
      },
      options,
    );
    document.addEventListener(
      "dragend",
      () => {
        nativeDrag = false;
      },
      options,
    );
    document.addEventListener("contextmenu", hide, options);
    document.addEventListener("visibilitychange", hide, options);
    document.addEventListener(
      "scroll",
      () => {
        if (!hovered) return;
        // 滚动期间避免每帧调用 elementFromPoint 触发同步命中测试，停滚后再同步一次指针形态
        if (scrollTimer !== undefined) window.clearTimeout(scrollTimer);
        scrollTimer = window.setTimeout(() => {
          scrollTimer = undefined;
          if (hovered && active && frame === undefined) scheduleFrame(null);
        }, 120);
      },
      options,
    );
    window.addEventListener(
      "blur",
      () => {
        nativeDrag = false;
        hide();
      },
      options,
    );
    media.addEventListener("change", hide, options);
    reducedMotion.addEventListener(
      "change",
      () => {
        const wasHovering = hovered !== null;
        visible = undefined;
        hide();
        if (wasHovering) showCursor(hitTarget(), true);
      },
      options,
    );

    if (media.matches) getAsset("normal");
    return () => {
      listeners.abort();
      hide();
    };
  }, []);

  return <div aria-hidden="true" className="forge-pointer" ref={cursor} />;
}
