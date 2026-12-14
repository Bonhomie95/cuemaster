import { Ball, H, W, R, P, World, pocketCushions } from "../physics/engine";
import { Progress } from "./progress";
import * as det from "../physics/detmath";

export type CpuStyle = "safe" | "power" | "spin" | "steady";
export type CpuOpponent = {
  name: string;
  avatar: number;
  skill: number;
  tier: string;
  kind: "cpu";
  style?: CpuStyle;
  motto?: string;
};
/**
 * The computer's rivals, each with a playing style the planner actually uses. New ones go on
 * the end: a match stores its rival, but tests pick theirs by position. A look is numbered as in
 * the app's avatar picker: 0 the man's portrait, 1 the woman's, then 2-16 the balls 1-15.
 */
export const personas: {
  name: string;
  style: CpuStyle;
  motto: string;
  look: number;
}[] = [
  { name: "Maya", style: "safe", motto: "Plays the percentages", look: 1 },
  { name: "Theo", style: "steady", motto: "Never rushes a shot", look: 0 },
  { name: "Amara", style: "spin", motto: "Lives on the cue ball", look: 5 },
  { name: "Kai", style: "power", motto: "Breaks like a hammer", look: 7 },
  { name: "Zara", style: "spin", motto: "Draw, follow, repeat", look: 10 },
  { name: "Luca", style: "safe", motto: "Short balls, long games", look: 4 },
  { name: "Imani", style: "steady", motto: "One ball at a time", look: 1 },
  { name: "Rio", style: "power", motto: "Hits everything hard", look: 6 },
  { name: "Kenji", style: "steady", motto: "Reads the table twice", look: 0 },
  { name: "Elena", style: "spin", motto: "Makes the cue ball talk", look: 13 },
  { name: "Oscar", style: "power", motto: "Opens the rack wide", look: 8 },
  { name: "Ingrid", style: "safe", motto: "Leaves you nothing", look: 1 },
  {
    name: "Ravi",
    style: "steady",
    motto: "Patient to the last ball",
    look: 11,
  },
  { name: "Leila", style: "spin", motto: "Side spin, soft hands", look: 15 },
  { name: "Tomas", style: "power", motto: "Fortune favours the bold", look: 0 },
  { name: "Nadia", style: "safe", motto: "Plays the long game", look: 12 },
];
export function cpuSkill(stats: {
  cpuWins?: number;
  cpuLosses?: number;
  cpuStreak?: number;
}) {
  const wins = stats.cpuWins || 0,
    losses = stats.cpuLosses || 0,
    streak = stats.cpuStreak || 0;
  // Smoothed record prevents a single result from swinging difficulty wildly.
  return Math.max(
    0.18,
    Math.min(
      0.92,
      0.48 +
        (wins / (wins + losses + 8) - losses / (wins + losses + 8)) * 0.28 +
        Math.max(-4, Math.min(6, streak)) * 0.055,
    ),
  );
}
/**
 * Strength for an opponent seated against a player, from that player's last five results
 * (1 = win, 0 = loss) and the room. A losing run meets a softer game, a winning run a harder
 * one, and a newcomer gets a slightly easy first rack; the higher rooms' regulars are better.
 */
export const FORM = {
  base: 0.3,
  span: 0.45,
  newcomer: 0.4,
  perVenue: 0.03,
  jitter: 0.05,
  min: 0.25,
  max: 0.9,
};
export function formSkill(
  form: readonly number[],
  /** The table's place on the ladder, 1 for Lagos: higher rooms seat stronger regulars. */
  venueTier = 1,
  random = Math.random,
) {
  const recent = form.slice(-5);
  const rate = recent.length
    ? recent.reduce((a, b) => a + b, 0) / recent.length
    : FORM.newcomer;
  const skill =
    FORM.base +
    FORM.span * rate +
    FORM.perVenue * Math.max(0, venueTier - 1) +
    (random() - 0.5) * 2 * FORM.jitter;
  return Math.max(FORM.min, Math.min(FORM.max, skill));
}
export function makeCpu(
  stats: Parameters<typeof cpuSkill>[0],
  seed: number,
  /** The player's own look: a rival never wears it, so the two seats never show one face. */
  avoid = -1,
): CpuOpponent {
  const skill = cpuSkill(stats),
    i = Math.abs(seed) % personas.length,
    look = personas[i].look;
  return {
    name: personas[i].name,
    // On a clash a portrait gives way to a ball and a ball to the next ball.
    avatar:
      look !== avoid ? look : look < 2 ? 2 + (i % 15) : 2 + ((look - 1) % 15),
    kind: "cpu",
    skill,
    tier: skill < 0.35 ? "Relaxed" : skill > 0.7 ? "Expert" : "Club",
    style: personas[i].style,
    motto: personas[i].motto,
  };
}
export type CpuShot = {
  angle: number;
  power: number;
  side: number;
  top: number;
  /** The pocket called, on tables past Classic (same order as `pockets`). */
  pocket?: number;
};
const pockets = [
  [-H, -W],
  [0, -W - 0.045],
  [H, -W],
  [-H, W],
  [0, W + 0.045],
  [H, W],
];
function clearPath(
  balls: Ball[],
  ax: number,
  az: number,
  bx: number,
  bz: number,
  skip: number[],
) {
  const dx = bx - ax,
    dz = bz - az,
    d2 = dx * dx + dz * dz;
  return !balls.some((b) => {
    if (b.pocketed || skip.includes(b.id)) return false;
    const t = Math.max(
      0,
      Math.min(1, ((b.x - ax) * dx + (b.z - az) * dz) / d2),
    );
    return det.hypot(b.x - ax - t * dx, b.z - az - t * dz) < 2 * R + 0.002;
  });
}
export function planCpuShot(
  balls: Ball[],
  progress: Progress,
  skill: number,
  isBreak: boolean,
  random = Math.random,
  style: CpuStyle = "steady",
): CpuShot {
  const cue = balls.find((b) => b.id === 0)!;
  if (isBreak)
    return {
      angle: det.atan2(-cue.z, H / 2 - cue.x) + (random() - 0.5) * 0.018,
      power: Math.min(1, (0.78 + skill * 0.18) * (style === "power" ? 1.1 : 1)),
      side: 0,
      top: 0,
    };
  const legal = balls.filter(
    (b) =>
      b.id &&
      !b.pocketed &&
      !progress.targetWarning(
        b.id,
        false,
        balls.map((b) => b.id),
      ),
  );
  const candidates: {
    angle: number;
    power: number;
    score: number;
    pocket: number;
  }[] = [];
  // Past Classic: the 8 goes only to the last pocket at tier 3, and only off a cushion at 4.
  const rules = progress.rules,
    last = rules === 3 ? progress.lastPocket() : null;
  for (const b of legal)
    for (let i = 0; i < pockets.length; i++) {
      if (b.id === 8 && (rules === 4 || (last !== null && i !== last)))
        continue;
      const [px, pz] = pockets[i];
      const d = det.hypot(px - b.x, pz - b.z),
        ux = (px - b.x) / d,
        uz = (pz - b.z) / d;
      const gx = b.x - 2 * R * ux,
        gz = b.z - 2 * R * uz;
      if (Math.abs(gx) > H - R || Math.abs(gz) > W - R) continue;
      const travel = det.hypot(gx - cue.x, gz - cue.z);
      const cut = ((gx - cue.x) * ux + (gz - cue.z) * uz) / travel;
      if (
        cut < 0.25 ||
        !clearPath(balls, cue.x, cue.z, gx, gz, [0, b.id]) ||
        !clearPath(balls, b.x, b.z, px, pz, [0, b.id])
      )
        continue;
      const velocity = Math.sqrt(2 * 0.012 * 9.81 * (d + 0.22)) / 0.7 / cut;
      const v =
        Math.sqrt(velocity * velocity + 2 * 0.012 * 9.81 * travel) / 0.71;
      const power = Math.max(
        0.13,
        Math.min(0.55, det.pow((v - 0.18) / 10.82, 1 / 1.45)),
      );
      candidates.push({
        angle: det.atan2(gz - cue.z, gx - cue.x),
        power,
        // Safe players weight distance heavily and take the short ball; the rest prefer the cut.
        score: cut * 3 - travel * (style === "safe" ? 2 : 1) - d * 0.5,
        pocket: i,
      });
    }
  const eight = legal.find((b) => b.id === 8);
  // Banks: the only way to pot the 8 at Bank the 8, a second way into the last pocket at 3.
  if (eight && (rules === 4 || (rules === 3 && last !== null)))
    candidates.push(...banks(balls, cue, eight, last));
  candidates.sort((a, b) => b.score - a.score);
  // Only stronger rivals consider the best options; lower skill has more aim/power variation.
  const best =
    candidates[
      Math.min(
        candidates.length - 1,
        Math.floor(random() * (1 - skill) * Math.min(4, candidates.length)),
      )
    ];
  let angle: number | undefined = best?.angle,
    pocket: number | undefined = best?.pocket,
    power: number | undefined = best?.power;
  if (angle === undefined) {
    const target =
      legal.find((b) => clearPath(balls, cue.x, cue.z, b.x, b.z, [0, b.id])) ||
      legal[0];
    // Past Classic a full hit on the 8 drops it uncalled too often: touch it to a cushion instead.
    const safe =
      rules && target?.id === 8 ? eightSafety(balls, cue, target) : null;
    angle = safe
      ? safe.angle
      : target
        ? det.atan2(target.z - cue.z, target.x - cue.x)
        : 0;
    power = safe?.power;
    // A safety still names a pocket, so the 8 is never left uncalled.
    if (rules && target)
      pocket =
        target.id === 8 && last !== null
          ? last
          : pockets
              .map(([px, pz], i) => ({
                i,
                d: det.hypot(px - target.x, pz - target.z),
              }))
              .sort((a, b) => a.d - b.d)[0].i;
  }
  return {
    ...(rules && pocket !== undefined ? { pocket } : {}),
    angle:
      angle + (random() - 0.5) * (0.003 + (1 - skill) * (1 - skill) * 0.11),
    power: Math.max(
      0.1,
      Math.min(
        0.65,
        (power || 0.32) *
          (style === "power" ? 1.25 : style === "safe" ? 0.9 : 1) *
          (1 + (random() - 0.5) * (1 - skill) * 0.5),
      ),
    ),
    side: 0,
    // Spin players use follow or draw on every pot; it changes where the cue ball ends up,
    // not whether the object ball drops, so their potting is unchanged.
    top: style === "spin" ? (random() < 0.5 ? 0.35 : -0.35) : 0,
  };
}
/**
 * How far the planner pushes the mirrored pocket out. Not the cushion's restitution (0.80 to
 * 0.87 in the engine): the bounce also loses the 8's roll. Calibrated on the engine, cue ball
 * and 8 alone with a perfect stroke: 0.68 drops about 22% of banks, 0.84 drops 5%.
 */
const BANK_E = 0.68;
/**
 * One-cushion banks of the 8 at Bank the 8: aim the 8 at the pocket mirrored across a cushion,
 * pushed out by 1/e because the cushion takes speed off the bounce. Never off the pocket's own
 * cushions, which is a rail run and not a bank.
 */
function banks(balls: Ball[], cue: Ball, eight: Ball, only: number | null) {
  const found: {
    angle: number;
    power: number;
    score: number;
    pocket: number;
  }[] = [];
  const X = H - R,
    Z = W - R;
  for (let i = 0; i < pockets.length; i++) {
    if (only !== null && i !== only) continue;
    const [px, pz] = pockets[i];
    for (let c = 0; c < 4; c++) {
      if (pocketCushions(i).includes(c)) continue;
      // The cushion line the ball's centre meets, and the pocket mirrored beyond it.
      const alongZ = c < 2,
        line = c === 0 ? -Z : c === 1 ? Z : c === 2 ? -X : X,
        out = Math.sign(line),
        tx = alongZ ? px : line + out * (Math.abs(px - line) / BANK_E),
        tz = alongZ ? line + out * (Math.abs(pz - line) / BANK_E) : pz;
      const dx = tx - eight.x,
        dz = tz - eight.z,
        len = det.hypot(dx, dz),
        ux = dx / len,
        uz = dz / len,
        toward = alongZ ? uz * out : ux * out;
      if (toward <= 0.05) continue;
      const t = (alongZ ? line - eight.z : line - eight.x) / (alongZ ? uz : ux),
        cx = eight.x + ux * t,
        cz = eight.z + uz * t;
      // The bounce must land on open cushion, clear of the corner and side pocket mouths.
      if (
        alongZ
          ? Math.abs(cx) > H - 2.5 * R || Math.abs(cx) < P.sideHalf + 1.5 * R
          : Math.abs(cz) > W - 2.5 * R
      )
        continue;
      const gx = eight.x - 2 * R * ux,
        gz = eight.z - 2 * R * uz;
      if (Math.abs(gx) > H - R || Math.abs(gz) > W - R) continue;
      const travel = det.hypot(gx - cue.x, gz - cue.z),
        cut = ((gx - cue.x) * ux + (gz - cue.z) * uz) / travel;
      if (
        cut < 0.3 ||
        !clearPath(balls, cue.x, cue.z, gx, gz, [0, 8]) ||
        !clearPath(balls, eight.x, eight.z, cx, cz, [0, 8]) ||
        !clearPath(balls, cx, cz, px, pz, [0, 8])
      )
        continue;
      const d = t + det.hypot(px - cx, pz - cz),
        velocity = Math.sqrt(2 * 0.012 * 9.81 * (d + 0.3)) / 0.7 / cut / BANK_E,
        v = Math.sqrt(velocity * velocity + 2 * 0.012 * 9.81 * travel) / 0.71;
      found.push({
        angle: det.atan2(gz - cue.z, gx - cue.x),
        power: Math.max(
          0.15,
          Math.min(0.62, det.pow((v - 0.18) / 10.82, 1 / 1.45)),
        ),
        score: cut * 3 - travel - d * 0.5,
        pocket: i,
      });
    }
  }
  return found;
}
/** Cue speed (as a power) that brings the cue ball `travel` metres and moves the object `push`. */
function gentle(travel: number, push: number, cut = 1) {
  const velocity = Math.sqrt(2 * 0.012 * 9.81 * push) / 0.7 / cut,
    v = Math.sqrt(velocity * velocity + 2 * 0.012 * 9.81 * travel) / 0.71;
  return Math.max(0.08, Math.min(0.4, det.pow((v - 0.18) / 10.82, 1 / 1.45)));
}
/**
 * No pot or bank on the 8. Past Classic an 8 that drops uncalled loses the rack, so: send it
 * softly to a cushion well away from every pocket; failing that, nudge it away from the pocket
 * it sits by; failing that, roll the cue ball into a cushion and give up ball in hand instead.
 */
function eightSafety(balls: Ball[], cue: Ball, eight: Ball) {
  let pick: { angle: number; power: number; score: number } | null = null,
    nudge: { angle: number; power: number; score: number } | null = null;
  const [nx, nz] = pockets.reduce((a, p) =>
      det.hypot(p[0] - eight.x, p[1] - eight.z) <
      det.hypot(a[0] - eight.x, a[1] - eight.z)
        ? p
        : a,
    ),
    nd = det.hypot(eight.x - nx, eight.z - nz);
  for (let k = 0; k < 24; k++) {
    const a = (k / 24) * 2 * Math.PI,
      ux = det.cos(a),
      uz = det.sin(a),
      gx = eight.x - 2 * R * ux,
      gz = eight.z - 2 * R * uz;
    if (Math.abs(gx) > H - R || Math.abs(gz) > W - R) continue;
    const travel = det.hypot(gx - cue.x, gz - cue.z),
      cut = ((gx - cue.x) * ux + (gz - cue.z) * uz) / travel;
    if (cut < 0.25 || !clearPath(balls, cue.x, cue.z, gx, gz, [0, 8])) continue;
    const reach = Math.min(
        ux > 0 ? (H - R - eight.x) / ux : ux < 0 ? (-H + R - eight.x) / ux : 9,
        uz > 0 ? (W - R - eight.z) / uz : uz < 0 ? (-W + R - eight.z) / uz : 9,
      ),
      hx = eight.x + ux * reach,
      hz = eight.z + uz * reach,
      score = cut - reach - travel * 0.5;
    if (
      cut >= 0.4 &&
      !pockets.some(([px, pz]) => det.hypot(px - hx, pz - hz) < 6 * R) &&
      clearPath(balls, eight.x, eight.z, hx, hz, [0, 8])
    ) {
      if (!pick || score > pick.score)
        pick = {
          angle: det.atan2(gz - cue.z, gx - cue.x),
          power: gentle(travel, reach + 0.15, cut),
          score,
        };
      continue;
    }
    const away = (ux * (eight.x - nx) + uz * (eight.z - nz)) / nd;
    if (away > 0.5 && (!nudge || away > nudge.score))
      nudge = {
        angle: det.atan2(gz - cue.z, gx - cue.x),
        power: gentle(travel, 0.08, cut),
        score: away,
      };
  }
  if (pick || nudge) return pick || nudge;
  for (let k = 0; k < 24; k++) {
    const a = (k / 24) * 2 * Math.PI,
      ux = det.cos(a),
      uz = det.sin(a),
      reach = Math.min(
        ux > 0 ? (H - R - cue.x) / ux : ux < 0 ? (-H + R - cue.x) / ux : 9,
        uz > 0 ? (W - R - cue.z) / uz : uz < 0 ? (-W + R - cue.z) / uz : 9,
      );
    if (
      clearPath(
        balls,
        cue.x,
        cue.z,
        cue.x + ux * reach,
        cue.z + uz * reach,
        [0],
      )
    )
      return { angle: a, power: gentle(reach + 0.05, 0), score: 0 };
  }
  return null;
}
/**
 * Ball in hand as a person plays it: the cue ball goes a short way back on a legal ball's line
 * to a pocket, for an easy pot. Weaker rivals leave themselves a longer shot with some cut.
 * Candidates are scored with the shot planner's own sums, so the shot that follows is usually
 * the one set up. Null when nothing fits; the caller falls back to `cpuPlacement`. Apps up to Android 16 and iPhone 23 never use it offline: the referee
 * replays their racks with `cpuPlacement` (see `Session.botPlacement`).
 */
export function planPlacement(
  balls: Ball[],
  progress: Progress,
  headString: boolean,
  skill: number,
  random: () => number,
  style: CpuStyle = "steady",
): { x: number; z: number } | null {
  const w = new World(balls);
  const rules = progress.rules,
    last = rules === 3 ? progress.lastPocket() : null;
  const legal = balls.filter(
    (b) =>
      b.id &&
      !b.pocketed &&
      !progress.targetWarning(
        b.id,
        false,
        balls.map((b) => b.id),
      ),
  );
  // A few millimetres clear of every ball, cushion and jaw, so the phone's own check agrees.
  const roomy = (x: number, z: number) =>
    (!headString || x <= -H / 2 - 0.004) &&
    [0, 0.003, -0.003].every(
      (d) => w.placeCue(x + d, z) && w.placeCue(x, z + d),
    );
  const slack = 1 - Math.max(0, Math.min(1, skill)),
    back = 0.14 + random() * 0.12 + slack * 0.3,
    turn = (random() - 0.5) * slack * 0.6,
    cut = det.cos(turn),
    sin = det.sin(turn);
  let best: { x: number; z: number; score: number } | null = null;
  for (const b of legal)
    for (let i = 0; i < pockets.length; i++) {
      if (b.id === 8 && (rules === 4 || (last !== null && i !== last)))
        continue;
      const [px, pz] = pockets[i];
      const d = det.hypot(px - b.x, pz - b.z),
        ux = (px - b.x) / d,
        uz = (pz - b.z) / d;
      const gx = b.x - 2 * R * ux,
        gz = b.z - 2 * R * uz,
        // The cue ball's way in to the ghost ball, turned off the pocket line by the cut.
        vx = ux * cut - uz * sin,
        vz = ux * sin + uz * cut;
      // Behind the head string it goes on the same line, as far back as that takes.
      const travel =
          headString && vx > 0
            ? Math.max(back, (gx + H / 2 + 0.004) / vx)
            : back,
        x = gx - travel * vx,
        z = gz - travel * vz;
      if (
        travel > 1.6 ||
        Math.abs(gx) > H - R ||
        Math.abs(gz) > W - R ||
        !roomy(x, z) ||
        !clearPath(balls, x, z, gx, gz, [0, b.id]) ||
        !clearPath(balls, b.x, b.z, px, pz, [0, b.id])
      )
        continue;
      const score = cut * 3 - travel * (style === "safe" ? 2 : 1) - d * 0.5;
      if (!best || score > best.score) best = { x, z, score };
    }
  return best && { x: best.x, z: best.z };
}
export function cpuPlacement(
  balls: Ball[],
  headString: boolean,
): { x: number; z: number } | null {
  const w = new World(balls);
  // Try the open centre first, then a fine grid. Never teleport through another ball or rail.
  for (const x of [-H / 2, -H * 0.75, 0, H * 0.35, -H * 0.9, H * 0.7])
    for (const z of [0, -W * 0.5, W * 0.5, -W * 0.8, W * 0.8]) {
      if (headString && x > -H / 2) continue;
      if (w.placeCue(x, z)) return { x, z };
    }
  for (let x = -H + R + 0.005; x < H - R; x += R)
    for (let z = -W + R + 0.005; z < W - R; z += R) {
      if (headString && x > -H / 2) continue;
      if (w.placeCue(x, z)) return { x, z };
    }
  return null;
}
