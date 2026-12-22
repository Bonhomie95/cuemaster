import { H, W, R } from "../physics/engine";
/** Lift the butt so the shaft clears the rail, including when the tip is near a pocket jaw. */
export function cueElevation(
  x: number,
  z: number,
  angle: number,
  tipY: number,
) {
  const dx = -Math.cos(angle),
    dz = -Math.sin(angle);
  const distances = [
    dx > 0 ? (H - x) / dx : dx < 0 ? (-H - x) / dx : Infinity,
    dz > 0 ? (W - z) / dz : dz < 0 ? (-W - z) / dz : Infinity,
  ];
  const back = Math.max(
    0.008,
    Math.min(...distances.filter((d) => d >= 0)) - R - 0.018,
  );
  return Math.max(0.035, Math.atan2(Math.max(0, 0.095 - tipY), back));
}

/** Frame the full cue ball above the return tray in the low camera.
 * Reserve a little extra space for the end of the shaft behind the ball. */
export const AIM_BACK = 1.5;
export const AIM_HEIGHT = 0.54;
export function aimLookAhead(
  height: number,
  bottom: number,
  fovDegrees: number,
) {
  const lens = Math.tan((fovDegrees * Math.PI) / 360);
  const lowerEdge = Math.min(0.785, 1 - (bottom + 16) / Math.max(1, height));
  const center = Math.atan2(AIM_HEIGHT - R, AIM_BACK);
  const radius = Math.asin(R / Math.hypot(AIM_HEIGHT - R, AIM_BACK));
  const pitch = center + radius - Math.atan((lowerEdge * 2 - 1) * lens);
  return AIM_HEIGHT / Math.tan(pitch) - AIM_BACK;
}

/** When the rail forces the shaft above the eye line, looking down the
 * shaft would hide the contact point. Keep the guide in view instead. */
export function blocksAimCamera(elevation: number, tipY: number) {
  return (
    elevation >= Math.atan2(AIM_HEIGHT - tipY, AIM_BACK - R - 0.018) - 0.035
  );
}
