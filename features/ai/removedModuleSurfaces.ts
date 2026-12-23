/** Historical rows stay in storage; retired modules cannot expose or mutate them. */
export function isRemovedModuleAiSurface(surface: unknown): boolean {
  return surface === "compensation" || surface === "specialist-compensation" || surface === "performance" || surface === "talent-development";
}
