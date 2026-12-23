// Keep the two excluded modules unchanged during the site copy cleanup.
export function hasConciseAiCopy(surface: string) {
  return surface !== "performance" && surface !== "compensation";
}
