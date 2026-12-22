import { R } from "../physics/engine";

type Point = { x: number; z: number };
export type AimDrag = { offset: number; turn: number; shaft: boolean };

/** Retain the angular offset where the finger caught the shaft. The stick points
 * away from the shot, so aiming directly at the finger would flip it 180 degrees. */
export function grabAim(
  cue: Point,
  point: Point,
  angle: number,
  turn: number,
  direct: boolean,
): AimDrag | null {
  const x = point.x - cue.x,
    z = point.z - cue.z;
  const cos = Math.cos(angle),
    sin = Math.sin(angle);
  const along = -(x * cos + z * sin);
  const shaft =
    along > R &&
    along < 1.62 &&
    Math.abs(x * sin - z * cos) < Math.max(0.065, Math.min(0.11, along * 0.28));
  if (shaft && !direct) return null;
  return { shaft, turn, offset: shaft ? angle - Math.atan2(z, x) : 0 };
}
export function dragAim(
  grab: AimDrag | null,
  cue: Point,
  point: Point,
  angle: number,
  turn: number,
) {
  if (!grab || grab.turn !== turn) return angle;
  const x = point.x - cue.x,
    z = point.z - cue.z;
  if (x * x + z * z < (1.6 * R) ** 2) return angle;
  const delta = Math.atan2(z, x) + grab.offset - angle;
  // Keep the angle continuous across the -pi/pi seam.
  return angle + Math.atan2(Math.sin(delta), Math.cos(delta));
}
/** Give position shots more travel. Reserve full break speed for the end of the pull. */
export function strokePower(pull: number, precision = false) {
  const x = Math.max(0, Math.min(1, pull));
  return precision ? x * 0.2 : x * (0.69 + 0.31 * x * x);
}
