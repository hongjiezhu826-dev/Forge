"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { forwardRef, type ComponentPropsWithoutRef, type MouseEvent } from "react";
import { navigateWithMotion } from "../../../lib/client/motionNavigation";
import { supportsSiteMotion, useSiteMotion } from "./Motion";
import { cancelContentTransition } from "../../../lib/client/contentTransitions";

type Props = ComponentPropsWithoutRef<typeof Link>;

function nativeHref(props: Props) {
  const href = props.as ?? props.href;
  if (typeof href === "string") return href;
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(href.query ?? {})) {
    if (value === undefined) continue;
    for (const item of Array.isArray(value) ? value : [value]) query.append(key, String(item));
  }
  const path = href.pathname ?? "/";
  const search = href.search ?? (query.size ? `${path.includes("?") ? "&" : "?"}${query}` : "");
  const hash = href.hash ? (href.hash.startsWith("#") ? href.hash : `#${href.hash}`) : "";
  const host = href.host ?? href.hostname;
  const prefix = host ? `${href.protocol ?? ""}//${host}${href.port && !href.host ? `:${href.port}` : ""}` : "";
  return prefix + path + search + hash;
}

const AnimatedLink = forwardRef<HTMLAnchorElement, Props>(function AnimatedLink({ onClick, onNavigate, replace = false, scroll = true, ...props }, ref) {
  const router = useRouter();
  const motion = useSiteMotion();
  function click(event: MouseEvent<HTMLAnchorElement>) {
    onClick?.(event);
    const anchor = event.currentTarget;
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey
      || anchor.hasAttribute("download") || (anchor.target && anchor.target !== "_self") || anchor.getAttribute("aria-disabled") === "true") return;
    const target = new URL(anchor.href, window.location.href);
    if (target.origin !== window.location.origin || (target.pathname === window.location.pathname && target.search === window.location.search)
      || !supportsSiteMotion(target.pathname) || motion.reducedMotion || event.detail === 0) return;
    let prevented = false;
    onNavigate?.({ preventDefault: () => { prevented = true; } });
    event.preventDefault();
    if (prevented) return;
    const href = target.pathname + target.search + target.hash;
    navigateWithMotion(href, () => router[replace ? "replace" : "push"](href, { scroll }), motion, anchor);
  }
  return <Link prefetch={false} {...props} onClick={click} onNavigate={onNavigate} ref={ref} replace={replace} scroll={scroll} />;
});

const MotionLink = forwardRef<HTMLAnchorElement, Props>(function MotionLink(props, ref) {
  const motion = useSiteMotion();
  const onClick: Props["onClick"] = (event) => {
    props.onClick?.(event);
    if (props["aria-disabled"] === true || props["aria-disabled"] === "true") event.preventDefault();
  };
  const onNavigate: Props["onNavigate"] = (event) => {
    let prevented = false;
    props.onNavigate?.({ ...event, preventDefault: () => { prevented = true; event.preventDefault(); } });
    if (!prevented) cancelContentTransition();
  };
  if (props.download !== undefined && props.download !== false) {
    const anchorProps = { ...props };
    for (const key of ["as", "replace", "scroll", "prefetch", "passHref", "locale", "legacyBehavior", "onNavigate"] as const) delete anchorProps[key];
    return <a {...anchorProps} href={nativeHref(props)} onClick={onClick} ref={ref} />;
  }
  return motion.enabled ? <AnimatedLink {...props} onClick={onClick} onNavigate={onNavigate} ref={ref} />
    : <Link prefetch={false} {...props} onClick={onClick} onNavigate={onNavigate} ref={ref} />;
});
export default MotionLink;
