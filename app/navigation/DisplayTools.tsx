"use client";

import { Moon, SlidersHorizontal, Sun } from "lucide-react";
import { ToneButton } from "../../vendor/tone/ui/button";
import { ToneDensityToggle, type ToneDensity } from "../../vendor/tone/ui/density-toggle";
import { TonePopover } from "../../vendor/tone/ui/popover";
import { ToneSwitch } from "../../vendor/tone/ui/switch";
import { IconButton } from "../components/ui/Button";
import { appearanceCookie, type Appearance } from "../design-system/appearance";

export function DisplayTools({ value, onChange, controls = "all" }: {
  value: Appearance; onChange: (value: Appearance) => void; controls?: "all" | "theme" | "settings";
}) {
  function update(change: Partial<Appearance>) {
    const next = { ...value, ...change };
    const root = document.documentElement;
    root.dataset.toneMode = next.mode;
    root.dataset.toneDensity = next.density;
    root.dataset.toneSurface = next.surface;
    root.dataset.toneMotion = next.motion;
    root.style.colorScheme = next.mode;
    const encoded = [next.mode, next.density, next.surface, next.motion].join(".");
    document.cookie = `${appearanceCookie}=${encoded}; Path=/; SameSite=Lax; Max-Age=31536000`;
    onChange(next);
  }

  const dark = value.mode === "dark";
  return <>
    {controls !== "theme" && <TonePopover align="end" title="显示设置" className="forge-display-panel" trigger={
      <ToneButton size="icon" aria-label="显示设置" variant="ghost" className="global-utility-control">
        <SlidersHorizontal aria-hidden="true" size={17} />
      </ToneButton>
    }>
      <div className="forge-display-fields">
        <div>
          <div className="forge-display-label">信息密度</div>
          <ToneDensityToggle<ToneDensity> density={value.density} onChange={density => update({ density })} showSpacious />
        </div>
        <ToneSwitch label="降低透明度" checked={value.surface === "solid"}
          onCheckedChange={solid => update({ surface: solid ? "solid" : "glass" })} />
        <ToneSwitch label="减少动态效果" checked={value.motion === "instant"}
          onCheckedChange={instant => update({ motion: instant ? "instant" : "normal" })} />
      </div>
    </TonePopover>}
    {controls !== "settings" && <IconButton tooltip={controls === "theme" ? false : undefined} label={dark ? "切换浅色" : "切换深色"} className="global-utility-control"
      onClick={() => update({ mode: dark ? "light" : "dark" })}>
      {dark ? <Sun size={17} /> : <Moon size={17} />}
    </IconButton>}
  </>;
}
