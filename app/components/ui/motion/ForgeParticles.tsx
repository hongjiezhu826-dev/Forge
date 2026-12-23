"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, m } from "motion/react";
import { useSiteMotion } from "../Motion";

export type ForgeParticleTone = "brand" | "emerald" | "gold";
export type ForgeSparkPalette = "mixed" | "brand" | "emerald";

type SparkTone = "brand" | "amber" | "gold" | "emerald" | "mint";

const SPARK_PALETTES: Record<ForgeSparkPalette, readonly SparkTone[]> = {
  mixed: ["brand", "amber", "gold", "emerald", "mint"],
  brand: ["brand", "amber", "gold"],
  emerald: ["emerald", "mint", "gold"],
};

/**
 * 全局视口级瞬态火花发射器：直接挂载至 document.body（position: fixed），永不被父容器 overflow:hidden 裁切。
 * 自动遵守 prefers-reduced-motion 并在无 Web Animations API 的测试环境中安全退让。
 */
export function fireForgeSparks(
  x: number,
  y: number,
  options?: { count?: number; palette?: ForgeSparkPalette },
): void {
  if (typeof window === "undefined" || typeof document === "undefined" || !document.body) return;
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
  if (!Number.isFinite(x) || !Number.isFinite(y)) return;
  if (typeof Element.prototype.animate !== "function") return;

  const count = Math.max(6, Math.min(options?.count ?? 14, 24));
  const tones = SPARK_PALETTES[options?.palette ?? "mixed"];

  for (let index = 0; index < count; index += 1) {
    const el = document.createElement("span");
    el.className = "forge-spark-dot";
    el.setAttribute("aria-hidden", "true");
    el.dataset.sparkTone = tones[index % tones.length];
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
    document.body.appendChild(el);

    const angle = (Math.PI * 2 * index) / count + (((index * 37) % 10) - 5) * 0.045;
    const distance = 34 + ((index * 29) % 44);
    const dx = Math.cos(angle) * distance;
    const dy = Math.sin(angle) * distance;
    let animation: Animation;
    try {
      animation = el.animate(
        [
          { transform: "translate(-50%, -50%) scale(0.45)", opacity: 1 },
          {
            transform: `translate(calc(-50% + ${dx.toFixed(1)}px), calc(-50% + ${dy.toFixed(1)}px)) scale(0.12)`,
            opacity: 0,
          },
        ],
        { duration: 520, easing: "cubic-bezier(0.16, 1, 0.3, 1)", fill: "forwards" },
      );
    } catch {
      el.remove();
      return;
    }
    animation.onfinish = () => el.remove();
    animation.oncancel = () => el.remove();
  }
}

export function fireForgeSparksFromElement(
  element: Element | null | undefined,
  options?: { count?: number; palette?: ForgeSparkPalette },
): void {
  if (!element || typeof element.getBoundingClientRect !== "function") return;
  const rect = element.getBoundingClientRect();
  if (rect.width <= 0 && rect.height <= 0) return;
  fireForgeSparks(rect.left + rect.width / 2, rect.top + rect.height / 2, options);
}

type ParticleItem = {
  id: number;
  dx: number;
  dy: number;
  rotate: number;
  scale: number;
  tone: ForgeParticleTone;
  shape: "dot" | "diamond";
};

const BURST_ANGLES = [-155, -125, -95, -62, -32, 0, 28, 65, 110, 148];

/**
 * 局部瞬态暖陶/翡翠微粒发射器，保留以兼容局部定位消费者，自动遵守 prefers-reduced-motion。
 */
export function useForgeParticles(defaultTone: ForgeParticleTone = "brand") {
  const { reducedMotion } = useSiteMotion();
  const [particles, setParticles] = useState<ParticleItem[]>([]);
  const nextId = useRef(1);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  const burst = useCallback((options?: { tone?: ForgeParticleTone; count?: number; spread?: number }) => {
    if (reducedMotion || typeof window === "undefined") return;
    const tone = options?.tone ?? defaultTone;
    const count = Math.max(4, Math.min(options?.count ?? 10, BURST_ANGLES.length));
    const spread = options?.spread ?? 44;
    const base = nextId.current;
    nextId.current += count;
    const nextBatch: ParticleItem[] = Array.from({ length: count }, (_, idx) => {
      const deg = BURST_ANGLES[idx % BURST_ANGLES.length] + ((idx % 3) - 1) * 9;
      const rad = (deg * Math.PI) / 180;
      const radius = spread * (0.68 + ((idx * 17) % 10) / 22);
      const itemTone: ForgeParticleTone = idx % 4 === 0 && tone === "brand" ? "gold" : tone;
      return {
        id: base + idx,
        dx: Math.round(Math.cos(rad) * radius),
        dy: Math.round(Math.sin(rad) * radius - 6),
        rotate: (idx % 2 === 0 ? 1 : -1) * (45 + idx * 18),
        scale: 0.72 + ((idx * 13) % 5) * 0.12,
        tone: itemTone,
        shape: idx % 2 === 0 ? "diamond" : "dot",
      };
    });
    setParticles(nextBatch);
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      setParticles([]);
      timerRef.current = null;
    }, 560);
  }, [defaultTone, reducedMotion]);

  return { particles, burst };
}

export function ForgeParticleLayer({ particles }: { particles: ParticleItem[] }) {
  if (particles.length === 0) return null;
  return (
    <span aria-hidden="true" className="forge-particles-layer">
      <AnimatePresence>
        {particles.map((item) => (
          <m.span
            key={item.id}
            className="forge-particle"
            data-shape={item.shape}
            data-tone={item.tone}
            initial={{ x: -3, y: -3, scale: 0.3, opacity: 1, rotate: 0 }}
            animate={{
              x: item.dx - 3,
              y: item.dy - 3,
              scale: [item.scale, item.scale * 1.15, 0],
              opacity: [1, 0.95, 0],
              rotate: item.rotate,
            }}
            exit={{ opacity: 0, scale: 0 }}
            transition={{ duration: 0.52, ease: [0.16, 1, 0.3, 1] }}
          />
        ))}
      </AnimatePresence>
    </span>
  );
}
