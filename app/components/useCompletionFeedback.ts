import { useSiteMotion } from "./ui/Motion";

export function useCompletionFeedback() {
  const { enabled, reducedMotion } = useSiteMotion();
  return () => enabled && !reducedMotion
    ? new Promise<void>(resolve => window.setTimeout(resolve, 200))
    : undefined;
}
