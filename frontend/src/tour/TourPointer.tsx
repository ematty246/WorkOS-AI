import type { Box } from "./TourTargetRegistry";

export type Side = "top" | "bottom" | "left" | "right";

/**
 * Animated arrow placed just outside the highlighted target, on the side facing
 * the narration panel, pointing at the target. It never overlaps the target.
 */
export function TourPointer({ box, side }: { box: Box; side: Side }) {
  const size = 30;
  const gap = 6;
  const cx = box.left + box.width / 2 - size / 2;
  const cy = box.top + box.height / 2 - size / 2;
  const pos =
    side === "bottom"
      ? { top: box.top + box.height + gap, left: cx }
      : side === "top"
        ? { top: box.top - size - gap, left: cx }
        : side === "right"
          ? { top: cy, left: box.left + box.width + gap }
          : { top: cy, left: box.left - size - gap };
  // The arrow artwork points up; rotate it to point back at the target.
  const rotate = { bottom: 0, top: 180, right: -90, left: 90 }[side];
  return (
    <div className={"vg-pointer vg-pointer-" + side} style={{ top: pos.top, left: Math.max(4, pos.left) }} aria-hidden="true">
      <svg width={size} height={size} viewBox="0 0 24 24" style={{ transform: `rotate(${rotate}deg)` }}>
        <path
          d="M12 2.5 4 12.5h5V21.5h6v-9h5z"
          fill="var(--brand)"
          stroke="#fff"
          strokeWidth="1.6"
          strokeLinejoin="round"
        />
      </svg>
    </div>
  );
}
