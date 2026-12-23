import type { ToneDensity } from "../../vendor/tone/ui/density-toggle";

export const appearanceCookie = "forge_display";

export type Appearance = {
  mode: "light" | "dark";
  density: ToneDensity;
  surface: "glass" | "solid";
  motion: "normal" | "instant";
};

export function readAppearance(value?: string): Appearance {
  const [mode, density, surface, motion] = value?.split(".") ?? [];
  return {
    mode: mode === "dark" ? "dark" : "light",
    density: density === "compact" || density === "spacious" ? density : "default",
    surface: surface === "solid" ? "solid" : "glass",
    motion: motion === "instant" ? "instant" : "normal",
  };
}

export function appearanceAttributes({ mode, density, surface, motion }: Appearance) {
  return {
    "data-tone-mode": mode,
    "data-tone-density": density,
    "data-tone-surface": surface,
    "data-tone-motion": motion,
    style: { colorScheme: mode },
  };
}
