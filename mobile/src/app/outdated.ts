/**
 * True when the server's minimum build for this platform is above this binary's build number
 * (iPhone build, Android version code). No minimum, no build number (web) or one that is not a
 * plain number lets the player in: a bad setting must never lock everyone out.
 */
export function tooOld(min: number | undefined, build: string | null): boolean {
  return !!min && !!build && /^\d+$/.test(build) && Number(build) < min;
}
