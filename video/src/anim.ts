import { Easing, interpolate, spring } from "remotion";

export const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;
export const easeOut = Easing.out(Easing.cubic);
export const easeInOut = Easing.inOut(Easing.cubic);

export function fadeIn(frame: number, start = 0, duration = 15): number {
  return interpolate(frame, [start, start + duration], [0, 1], { ...clamp, easing: easeOut });
}

export function fadeOut(frame: number, end: number, duration = 15): number {
  return interpolate(frame, [end - duration, end], [1, 0], { ...clamp, easing: easeInOut });
}

/** Opacity envelope for a whole scene: fade in at the start, out at the end. */
export function sceneOpacity(frame: number, durationInFrames: number, inDur = 14, outDur = 16): number {
  return Math.min(fadeIn(frame, 0, inDur), fadeOut(frame, durationInFrames, outDur));
}

/** Pixels of upward travel remaining for a "rise in" entrance. */
export function rise(frame: number, start = 0, duration = 22, distance = 28): number {
  return interpolate(frame, [start, start + duration], [distance, 0], { ...clamp, easing: easeOut });
}

/** Overshoot-free spring in [0, 1]. */
export function springIn(frame: number, fps: number, delay = 0, stiffness = 110): number {
  return spring({
    frame: Math.max(0, frame - delay),
    fps,
    config: { damping: 200, stiffness, mass: 0.9 },
  });
}

/** Linear progress in [0, 1] between two frames with ease-in-out. */
export function progress(frame: number, start: number, end: number): number {
  return interpolate(frame, [start, end], [0, 1], { ...clamp, easing: easeInOut });
}

/** Smoothly move between keyframed values: [[frame, value], ...]. */
export function keyframes(frame: number, points: Array<[number, number]>): number {
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  return interpolate(frame, xs, ys, { ...clamp, easing: easeInOut });
}
