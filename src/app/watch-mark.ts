// The corner mark of a title or container by how much is watched, as every client draws core's
// watchIcon: a full dot at 0, a ring with a wedge of what is left from 5 to 95 (from 12 o'clock,
// shrinking clockwise as more is watched), and no mark at 100.
import type { Schemas } from "@rabbit-ears/core";
import { containerStep, titleStep, watchIcon, type WatchStep } from "@rabbit-ears/core/watched";

/**
 * A movie's, episode's or video's step from its watch state: 0 with none. The API sends watchStep;
 * a state without it is counted from its position over durationMs.
 */
export const stateStep = (w: Schemas["WatchState"] | undefined, durationMs?: number): WatchStep =>
  !w ? 0 : (w.watchStep ?? titleStep(w.watched, w.positionMs, durationMs));

/** A show's step from its progress; a show the progress omits, as a kid's an adult hides, is 100. */
export const showStep = (p: Schemas["ShowProgress"] | undefined): WatchStep =>
  !p
    ? 100
    : (p.watchStep ??
      containerStep({
        total: p.episodes,
        watched: p.episodes - p.unwatched,
        started: p.inProgress,
      }));

export type Mark = { kind: "dot" } | { kind: "wedge"; path: string };

/** The mark of a step, in a 24-unit box; none at 100 or for what carries no step. */
export function markOf(step: WatchStep | undefined): Mark | undefined {
  if (step === undefined) return undefined;
  const icon = watchIcon(step);
  if (icon === "circle") return undefined;
  if (icon === "circle-filled") return { kind: "dot" };
  return { kind: "wedge", path: wedgePath(Number(icon.slice("circle-wedge-".length))) };
}

const fixed = (n: number) => String(Math.round(n * 1000) / 1000);

/** The filled share left of a radius-10 ring centered in a 24-unit box, for steps 5 to 95. */
export function wedgePath(step: WatchStep): string {
  const angle = (step / 100) * 2 * Math.PI;
  const x = fixed(12 + 10 * Math.sin(angle));
  const y = fixed(12 - 10 * Math.cos(angle));
  return `M12 12 L${x} ${y} A10 10 0 ${step < 50 ? 1 : 0} 1 12 2 Z`;
}
