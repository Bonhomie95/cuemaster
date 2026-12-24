export type Box = { width: number; height: number };

/** The narrowest layout an upright window gets; below it the whole picture is scaled down. */
const NARROW = 667;

/** The window itself when it is wide, otherwise a 16:9 band as wide as the window. */
export function landscapeBox({ width, height }: Box): Box & { scale: number } {
  if (width >= height) return { width, height, scale: 1 };
  const w = Math.max(width, NARROW);
  return { width: w, height: Math.round((w * 9) / 16), scale: width / w };
}
