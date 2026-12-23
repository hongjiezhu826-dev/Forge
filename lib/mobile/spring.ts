export type SpringState = {
  value: number;
  velocity: number;
  target: number;
};

export type SpringSpec = {
  response: number;
  dampingFraction: number;
  epsilon?: number;
};

const DEFAULT_EPSILON = 0.0005;
const MAX_FRAME = 0.05;
const MAX_SUBSTEP = 1 / 240;

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function smoothstep(t: number): number {
  const x = clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
}

export function createSpring(initial: number): SpringState {
  return { value: initial, velocity: 0, target: initial };
}

export function isSpringSettled(state: SpringState, epsilon = DEFAULT_EPSILON): boolean {
  return Math.abs(state.target - state.value) <= epsilon && Math.abs(state.velocity) <= epsilon;
}

export function stepSpring(state: SpringState, dtSec: number, spec: SpringSpec): boolean {
  const dt = clamp(dtSec, 0, MAX_FRAME);
  const omega = (2 * Math.PI) / spec.response;
  const k = omega * omega;
  const c = 2 * spec.dampingFraction * omega;
  // Very short responses need a smaller step to keep the damping term stable.
  const substepLimit = Math.min(MAX_SUBSTEP, 1 / (omega + c));
  const substeps = Math.max(1, Math.ceil(dt / substepLimit));
  const h = dt / substeps;

  for (let step = 0; step < substeps; step += 1) {
    const acceleration = k * (state.target - state.value) - c * state.velocity;
    state.velocity += acceleration * h;
    state.value += state.velocity * h;
  }

  if (!isSpringSettled(state, spec.epsilon)) return true;
  state.value = state.target;
  state.velocity = 0;
  return false;
}

type SpringAnimationOptions = { immediate?: boolean; onRest?: () => void };

/** Paint the current value, then request frames only while the spring is moving. */
export function animateSpring(
  state: SpringState,
  spec: SpringSpec,
  paint: (value: number) => void,
  { immediate = false, onRest }: SpringAnimationOptions = {},
): (() => void) | undefined {
  if (immediate || isSpringSettled(state, spec.epsilon)) {
    state.value = state.target;
    state.velocity = 0;
    paint(state.value);
    onRest?.();
    return;
  }

  let lastTime = performance.now();
  paint(state.value);
  let frame = requestAnimationFrame(tick);

  function tick(time: number) {
    const moving = stepSpring(state, (time - lastTime) / 1000, spec);
    lastTime = time;
    paint(state.value);
    if (moving) frame = requestAnimationFrame(tick);
    else onRest?.();
  }

  return () => cancelAnimationFrame(frame);
}
