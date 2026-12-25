// The watch mark as inline SVG in the accent, read out as its step's label.
import { stepLabel, type WatchStep } from "@rabbit-ears/core/watched";
import { markOf } from "../app/watch-mark";

export function WatchMark({
  step,
  className = "watch-mark",
}: {
  step?: WatchStep;
  className?: string;
}) {
  const mark = markOf(step);
  if (!mark || step === undefined) return null;
  return (
    <svg className={className} viewBox="0 0 24 24" role="img" aria-label={stepLabel(step)}>
      {mark.kind === "dot" ? (
        <circle cx="12" cy="12" r="10" fill="currentColor" />
      ) : (
        <>
          <circle cx="12" cy="12" r="10" fill="none" stroke="currentColor" strokeWidth="2" />
          <path d={mark.path} fill="currentColor" />
        </>
      )}
    </svg>
  );
}
