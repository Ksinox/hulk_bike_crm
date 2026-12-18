export type ParkingStory = "later" | "now" | "retro" | "free" | "partial" | "paid" | "resume" | "finish" | "approval" | "log";
export type MotionCue = {
  panel: string;
  area: string;
  target?: string;
  typeIn?: boolean;
  caption: string;
  ms: number;
};
export type MotionScenario = { label: string; story: ParkingStory; steps: MotionCue[] };
export type Scenario = MotionScenario | { label: string; steps: MotionCue[] };
export interface Demonstration {
  requests: number[];
  area: string;
  variants: Scenario[];
}

export function scenario(label: string, ...steps: MotionCue[]): Scenario {
  return { label, steps };
}
export function demo(request: number | number[], area: string, ...variants: Scenario[]): Demonstration {
  return { requests: typeof request === "number" ? [request] : request, area, variants };
}

export const duration = (step: MotionCue) => step.ms;

export function locate(steps: MotionCue[], elapsed: number) {
  let start = 0;
  for (const [index, step] of steps.entries()) {
    const ms = duration(step);
    if (elapsed < start + ms || index === steps.length - 1) {
      return { index, start, fraction: Math.min(1, Math.max(0, (elapsed - start) / ms)) };
    }
    start += ms;
  }
  throw new Error("В сценарии нет шагов");
}
