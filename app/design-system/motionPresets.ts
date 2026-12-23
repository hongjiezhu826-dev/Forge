import type { Transition } from "motion/react";

/**
 * FORGE HR OS 全站统一物理动效参数真源（灵动旗舰手感）。
 * 所有 motion/react 弹簧与过渡必须从此文件引用，禁止各业务组件随意发明魔法数字。
 */
export const FORGE_SPRINGS = {
  /** 导航滑块、Tabs 下划线、列表悬浮游标、下拉选项追踪 */
  snappyTrack: { type: "spring", stiffness: 380, damping: 28, mass: 0.85 },
  /** 卡片轻抬、按钮按压、胶囊弹入、抽屉/弹窗进场 */
  vivid: { type: "spring", stiffness: 320, damping: 22, mass: 0.95 },
  /** 雷达图多边形形变、干系人跃迁、知识飞轮旋转、3D 翻卡 */
  expressive: { type: "spring", stiffness: 260, damping: 20, mass: 1.0 },
  /** 液态赤陶釉汁拉丝、朱砂落章弹压 */
  ceremony: { type: "spring", stiffness: 340, damping: 18, mass: 1.0 },
  /** 高频键盘切换或极速关闭退场 */
  crispExit: { duration: 0.16, ease: [0.22, 1, 0.36, 1] },
} as const satisfies Record<string, Transition>;

export const FORGE_STAGGER = {
  cards: 0.045,
  dialogSlots: 0.025,
  maxItems: 8,
} as const;

export const FORGE_DENY_SHAKE_X = [0, -7, 7, -5, 5, -2, 0] as const;

export const FORGE_DENY_SHAKE_TRANSITION: Transition = {
  duration: 0.36,
  ease: [0.36, 0.07, 0.19, 0.97],
};

/** 计算封顶的错峰延迟，避免长列表第 8 项之后拖沓。 */
export function forgeStaggerDelay(index: number, step: number = FORGE_STAGGER.cards): number {
  const clamped = Math.max(0, Math.min(index, FORGE_STAGGER.maxItems));
  return Number((clamped * step).toFixed(4));
}
