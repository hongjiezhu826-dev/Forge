"use client";

import { Check } from "lucide-react";
import { m } from "motion/react";
import { FORGE_SPRINGS } from "../design-system/motionPresets";
import { useSiteMotion } from "../components/ui/Motion";

const LADDER = ["L1", "L2", "L3", "L4", "L5"] as const;

function levelIndex(level: string | null | undefined): number {
  const normalized = (level ?? "").trim().toUpperCase();
  return LADDER.findIndex((item) => item === normalized);
}

/**
 * 普通员工个人自助态：我的认证等级阶梯流光灯轨（L1 → L5）。
 */
export function PersonalQualificationTrack({ currentLevel }: { currentLevel?: string | null }) {
  const { reducedMotion } = useSiteMotion();
  const activeIdx = levelIndex(currentLevel);
  const progress = activeIdx < 0 ? 0 : activeIdx / (LADDER.length - 1);

  return (
    <div className="q-personal-ladder" aria-label={`认证等级阶梯，当前${currentLevel || "尚未认证"}`}>
      <div className="q-personal-ladder__rail" aria-hidden="true">
        <m.div
          className="q-personal-ladder__glow"
          initial={reducedMotion ? { scaleX: progress } : { scaleX: 0 }}
          animate={{ scaleX: progress }}
          transition={FORGE_SPRINGS.expressive}
        />
      </div>
      <ol className="q-personal-ladder__steps" role="list">
        {LADDER.map((level, idx) => {
          const achieved = activeIdx >= 0 && idx < activeIdx;
          const current = idx === activeIdx;
          return (
            <li
              key={level}
              className="q-personal-ladder__step"
              data-state={current ? "current" : achieved ? "achieved" : "upcoming"}
              aria-current={current ? "step" : undefined}
            >
              <span className="q-personal-ladder__node" aria-hidden="true">
                {achieved ? <Check size={12} strokeWidth={2.8} /> : idx + 1}
              </span>
              <strong>{level}</strong>
              <small>{current ? "当前等级" : achieved ? "已达成" : "进阶目标"}</small>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
