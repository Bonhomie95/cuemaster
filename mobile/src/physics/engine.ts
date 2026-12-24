import table from "./table.json";
import * as det from "./detmath";
/** SI units. x/z is cloth, y is vertical. Solid sphere I=2mr²/5.
 * Dimensions: WPA recommended equipment specifications (2024).
 * Cloth equations: Evan Kiefl, The physics of pool/billiards (2020).
 * Restitution/friction values are initial calibration parameters, not measurements.
 */
export const P = {
  ...table,
  g: 9.81,
  slide: 0.2,
  // pooltool default u_r; 0.012 made the cloth feel slow.
  roll: 0.01,
  spinDecel: 9,
  restitution: 0.96,
  // Cushion friction at the nose contact (Han 2005 / Mathavan 2010 range 0.14-0.25).
  cushionFriction: 0.2,
  tick: 1 / 240,
};
/** Ball-ball friction falls with slip speed: Alciatore TP A.14, mu = a + b·exp(-c·v). */
export function throwFriction(slip: number) {
  return 9.951e-3 + 0.108 * det.exp(-1.088 * slip);
}
export const H = P.length / 2,
  W = P.width / 2,
  R = P.radius;
/**
 * Where a ball drops, in ball radii so the mouths keep their proportions if the ball size
 * changes: past the side cushion line by `side`, or within `corner` of a corner (x + z). The
 * table draws each pocket's black from these numbers.
 */
export const DROP = {
  side: 0.9,
  sideMouth: 0.35,
  corner: 1.2,
  cornerReach: 3.2,
};
/** Cushion nose contact sits above the ball centre: sin θ = (nose − R)/R. */
const NOSE_SIN = Math.max(0, Math.min(0.5, (P.noseHeight - R) / R)),
  NOSE_COS = Math.sqrt(1 - NOSE_SIN * NOSE_SIN);
export type Ball = {
  id: number;
  x: number;
  z: number;
  vx: number;
  vz: number;
  wx: number;
  wy: number;
  wz: number;
  pocketed: boolean;
  drop: number;
  qx: number;
  qy: number;
  qz: number;
  qw: number;
};
export type Event = {
  type: "ball" | "rail" | "pocket" | "cue";
  a: number;
  b?: number;
  speed: number;
  time: number;
  /** Pocket events: which pocket (see `pocketIndex`). Rail events: which cushion, -1 a jaw. */
  at?: number;
};
/**
 * Pockets in one order everywhere: top-left, top middle, top-right, bottom-left, bottom middle,
 * bottom-right (top is −z). Cushions: 0 top, 1 bottom, 2 left (−x), 3 right (+x).
 */
export const pocketIndex = (x: number, z: number) =>
  (z > 0 ? 3 : 0) + (Math.abs(x) < P.sideHalf ? 1 : x < 0 ? 0 : 2);
/** The cushions that form a pocket's own mouth: a ball run along them is not a bank. */
export const pocketCushions = (pocket: number) =>
  pocket % 3 === 1
    ? [pocket < 3 ? 0 : 1]
    : [pocket < 3 ? 0 : 1, pocket % 3 === 0 ? 2 : 3];
export type Segment = {
  ax: number;
  az: number;
  bx: number;
  bz: number;
  jaw: boolean;
  cushion: number;
  /** Fixed geometry, worked out once: b − a, its length and squared length, and the normal. */
  dx: number;
  dz: number;
  l2: number;
  len: number;
  nx: number;
  nz: number;
};
export const rails: Segment[] = [];
function seg(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  cushion: number,
  jaw = false,
) {
  const dx = bx - ax,
    dz = bz - az,
    len = det.hypot(dx, dz);
  rails.push({
    ax,
    az,
    bx,
    bz,
    jaw,
    cushion,
    dx,
    dz,
    l2: dx * dx + dz * dz,
    len,
    nx: -dz / len,
    nz: dx / len,
  });
}
for (const s of [-1, 1]) {
  const long = s < 0 ? 0 : 1,
    short = s < 0 ? 2 : 3;
  for (const side of [-1, 1]) {
    const a = side * P.sideHalf,
      b = side * (H - P.cornerCut);
    seg(a, s * W, b, s * W, long);
    seg(a, s * W, side * (P.sideHalf - 0.5 * R), s * (W + 1.9 * R), long, true);
    seg(b, s * W, side * (H - 0.79 * R), s * (W + 1.45 * R), long, true);
  }
  seg(s * H, -W + P.cornerCut, s * H, W - P.cornerCut, short);
  for (const t of [-1, 1])
    seg(
      s * H,
      t * (W - P.cornerCut),
      s * (H + 1.45 * R),
      t * (W - 0.79 * R),
      short,
      true,
    );
}
/**
 * Resting orientation. The old value turned every ball's number patch straight up, which from
 * the overhead camera read as a white dot on a flat disc. Tilt and per-ball yaw put the number
 * and the stripe band on the side, as balls actually lie. Deterministic in `id`.
 */
function restingSpin(id: number) {
  const a = (0.9 + id * 1.37) / 2,
    t = 1.02 / 2;
  return {
    qx: det.cos(a) * det.sin(t),
    qy: det.cos(t) * det.sin(a),
    qz: -det.sin(a) * det.sin(t),
    qw: det.cos(a) * det.cos(t),
  };
}
export function ball(id: number, x: number, z: number): Ball {
  return {
    id,
    x,
    z,
    vx: 0,
    vz: 0,
    wx: 0,
    wy: 0,
    wz: 0,
    pocketed: false,
    drop: 0,
    ...restingSpin(id),
  };
}
/**
 * A real frozen rack is not a perfect lattice. With 0.08 mm gaps and no jitter the break ran
 * down the lattice lines like a Newton's cradle and potted 0.1 balls on average; sub-millimetre
 * imperfection (still visually frozen) breaks the lines up and pots ~0.6. Gap exceeds the worst
 * jitter approach (0.2 mm·√2 per ball) so racked balls never overlap.
 */
const RACK_GAP = 0.0003,
  RACK_JITTER = 0.0004;
export function rack(seed = 1): Ball[] {
  let s = seed >>> 0;
  const rand = () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
  const ids = [1, 10, 2, 3, 8, 11, 12, 4, 13, 5, 7, 6, 15, 14, 9];
  const balls = [ball(0, -H / 2, 0)];
  let n = 0;
  for (let row = 0; row < 5; row++)
    for (let col = 0; col <= row; col++)
      balls.push(
        ball(
          ids[n++],
          H / 2 +
            row * Math.sqrt(3) * (R + RACK_GAP) +
            (rand() - 0.5) * RACK_JITTER,
          (col - row / 2) * 2 * (R + RACK_GAP) + (rand() - 0.5) * RACK_JITTER,
        ),
      );
  return balls.sort((a, b) => a.id - b.id);
}
export function kinetic(b: Ball) {
  return (
    0.5 * P.mass * (b.vx * b.vx + b.vz * b.vz) +
    0.2 * P.mass * R * R * (b.wx * b.wx + b.wy * b.wy + b.wz * b.wz)
  );
}
export function moving(b: Ball) {
  return (
    !b.pocketed &&
    (det.hypot(b.vx, b.vz) > 1e-5 || det.hypot(b.wx, b.wy, b.wz) > 1e-4)
  );
}
function approachZero(v: number, d: number) {
  return Math.sign(v) * Math.max(0, Math.abs(v) - d);
}
/** Exact cloth integration within each sliding or rolling phase. */
export function cloth(b: Ball, dt: number) {
  if (b.vx === 0 && b.vz === 0 && b.wx === 0 && b.wy === 0 && b.wz === 0) {
    // At rest: what the sums below come to, signed zeros included.
    b.vx = b.vz = b.wx = 0;
    b.wz = -0;
    return;
  }
  const ox = b.wx,
    oy = b.wy,
    oz = b.wz;
  const ux = b.vx + R * b.wz,
    uz = b.vz - R * b.wx,
    u = det.hypot(ux, uz);
  if (u > 1e-7) {
    const transition = u / (3.5 * P.slide * P.g),
      t = Math.min(dt, transition);
    const ax = (-P.slide * P.g * ux) / u,
      az = (-P.slide * P.g * uz) / u;
    b.x += b.vx * t + 0.5 * ax * t * t;
    b.z += b.vz * t + 0.5 * az * t * t;
    b.vx += ax * t;
    b.vz += az * t;
    b.wx -= (2.5 * az * t) / R;
    b.wz += (2.5 * ax * t) / R;
    if (transition <= dt) {
      b.wx = b.vz / R;
      b.wz = -b.vx / R;
      roll(b, dt - t);
    }
  } else roll(b, dt);
  b.wy = approachZero(b.wy, P.spinDecel * dt);
  const wx = (ox + b.wx) * 0.5,
    wy = (oy + b.wy) * 0.5,
    wz = (oz + b.wz) * 0.5,
    mag = det.hypot(wx, wy, wz);
  if (mag > 1e-10) {
    const scale = det.sin(mag * dt * 0.5) / mag,
      dx = wx * scale,
      dy = wy * scale,
      dz = wz * scale,
      dw = det.cos(mag * dt * 0.5);
    const x = dw * b.qx + dx * b.qw + dy * b.qz - dz * b.qy,
      y = dw * b.qy - dx * b.qz + dy * b.qw + dz * b.qx,
      z = dw * b.qz + dx * b.qy - dy * b.qx + dz * b.qw,
      w = dw * b.qw - dx * b.qx - dy * b.qy - dz * b.qz;
    const n = det.hypot(x, y, z, w);
    b.qx = x / n;
    b.qy = y / n;
    b.qz = z / n;
    b.qw = w / n;
  }
}
function roll(b: Ball, dt: number) {
  const v = det.hypot(b.vx, b.vz);
  if (v > 1e-9) {
    const t = Math.min(dt, v / (P.roll * P.g)),
      f = Math.max(0, 1 - (P.roll * P.g * t) / v),
      d = t - (0.5 * P.roll * P.g * t * t) / v;
    b.x += b.vx * d;
    b.z += b.vz * d;
    b.vx *= f;
    b.vz *= f;
  } else {
    b.vx = 0;
    b.vz = 0;
  }
  b.wx = b.vz / R;
  b.wz = -b.vx / R;
}
/**
 * Shortcuts for `tick`. A break takes up to 53 steps in one 60 Hz frame, and testing all 120
 * pairs and 18 rails with full sums each time took longer than the frame on a phone, so the
 * balls skipped. Each shortcut only leaves out work that cannot change a result: the referee
 * replays every shot and must reach the same bits (tests/physics.test.ts, "the break is
 * unchanged"). No ball moves more than STRIDE in one step.
 */
const STRIDE = R * 0.12,
  /** Slower than this, one whole tick is within STRIDE. */
  SLOW2 = (STRIDE / P.tick) * (STRIDE / P.tick) * 0.999999,
  TOUCH2 = 2 * R * (2 * R),
  /** Further apart than this, two balls cannot touch in this step (2R + 2 strides = 2.24R). */
  NEAR2 = 3 * R * (3 * R),
  /** Every rail lies at |x| >= H or |z| >= W: inside by more than this, none is in reach. */
  REACH = R * 1.2,
  OUTSIDE2 = R * R * 1.000001;
const clearOfRails = (b: Ball) =>
  Math.abs(b.x) < H - REACH && Math.abs(b.z) < W - REACH;
export class World {
  /** Index pairs close enough to touch in the current step, in the order `tick` visits them. */
  private near: number[] = [];
  balls: Ball[];
  time = 0;
  events: Event[] = [];
  steps = 0;
  maxOverlap = 0;
  constructor(balls = rack()) {
    this.balls = balls.map((b) => ({ ...b }));
  }
  get active() {
    return this.balls.some(moving);
  }
  emit(type: Event["type"], a: number, speed: number, b?: number, at?: number) {
    this.events.push({ type, a, b, speed, time: this.time, at });
  }
  strike(angle: number, power: number, side = 0, top = 0) {
    const b = this.balls.find((b) => b.id === 0);
    if (!b || b.pocketed || this.active) return false;
    if (![angle, power, side, top].every(Number.isFinite)) return false;
    const len = det.hypot(side, top);
    if (len > 1) {
      side /= len;
      top /= len;
    }
    const v = 0.18 + det.pow(Math.max(0, Math.min(1, power)), 1.45) * 10.82;
    // Initial squirt approximation; calibrated independently from spin impulse.
    const a = angle - side * 0.025,
      dx = det.cos(a),
      dz = det.sin(a);
    b.vx = v * dx;
    b.vz = v * dz;
    b.wx = (2.5 * v * top * 0.5 * dz) / R;
    b.wz = (-2.5 * v * top * 0.5 * dx) / R;
    b.wy = (2.5 * v * side * 0.5) / R;
    this.emit("cue", 0, v);
    return true;
  }
  tick() {
    let left = P.tick;
    while (left > 1e-10) {
      let max2 = 0;
      for (const b of this.balls)
        if (!b.pocketed) max2 = Math.max(max2, b.vx * b.vx + b.vz * b.vz);
      let limit = left;
      if (!(max2 < SLOW2)) {
        let max = 0;
        for (const b of this.balls)
          if (!b.pocketed && !(b.vx * b.vx + b.vz * b.vz < max2 * 0.999999))
            max = Math.max(max, det.hypot(b.vx, b.vz));
        limit = Math.min(left, STRIDE / Math.max(max, 0.1));
      }
      const dt = this.contactStep(limit);
      for (const b of this.balls) if (!b.pocketed) cloth(b, dt);
      this.time += dt;
      this.steps++;
      // Repeated passes separate any residual overlap and resolve cushions.
      // A pass that changes nothing would only repeat itself.
      const { balls, near } = this;
      for (let pass = 0, changed = true; pass < 4 && changed; pass++) {
        changed = false;
        for (let n = 0; n < near.length; n += 2) {
          const a = balls[near[n]],
            b = balls[near[n + 1]],
            dx = b.x - a.x,
            dz = b.z - a.z;
          if (dx * dx + dz * dz >= TOUCH2) continue;
          if (this.collide(a, b)) changed = true;
        }
        for (const b of balls)
          if (!b.pocketed && this.cushions(b)) changed = true;
      }
      for (const b of this.balls) {
        if (b.pocketed) b.drop += dt;
        else this.capture(b);
      }
      left -= dt;
    }
  }
  /** Linear time-of-impact prediction, refined by the adaptive cloth steps. */
  contactStep(limit: number) {
    let first = limit;
    const circle = (
      dx: number,
      dz: number,
      vx: number,
      vz: number,
      r: number,
    ) => {
      const a = vx * vx + vz * vz,
        b = dx * vx + dz * vz,
        c = dx * dx + dz * dz - r * r;
      if (a < 1e-12 || b >= 0 || c < 0) return;
      const disc = b * b - a * c;
      if (disc < 0) return;
      const t = (-b - Math.sqrt(disc)) / a;
      if (t >= 0 && t < first) first = Math.max(1e-7, t + 1e-7);
    };
    const { balls, near } = this;
    near.length = 0;
    for (let i = 0; i < balls.length; i++) {
      const a = balls[i];
      if (a.pocketed) continue;
      for (let j = i + 1; j < balls.length; j++) {
        const b = balls[j];
        if (b.pocketed) continue;
        const dx = a.x - b.x,
          dz = a.z - b.z;
        if (dx * dx + dz * dz > NEAR2) continue;
        near.push(i, j);
        circle(dx, dz, a.vx - b.vx, a.vz - b.vz, 2 * R);
      }
      if ((a.vx === 0 && a.vz === 0) || clearOfRails(a)) continue;
      for (const s of rails) {
        circle(a.x - s.ax, a.z - s.az, a.vx, a.vz, R);
        circle(a.x - s.bx, a.z - s.bz, a.vx, a.vz, R);
        const { dx, dz, len, nx, nz } = s;
        const d = (a.x - s.ax) * nx + (a.z - s.az) * nz,
          v = a.vx * nx + a.vz * nz;
        if (Math.abs(d) >= R && d * v < 0) {
          const t = (Math.sign(d) * R - d) / v;
          const at =
            ((a.x + a.vx * t - s.ax) * dx + (a.z + a.vz * t - s.az) * dz) /
            (len * len);
          if (t >= 0 && t < first && at >= 0 && at <= 1)
            first = Math.max(1e-7, t + 1e-7);
        }
      }
    }
    return Math.min(limit, first);
  }
  /** Whether either ball changed. */
  collide(a: Ball, b: Ball, share = 1, skin = 0) {
    if (a.pocketed || b.pocketed) return false;
    const dx = b.x - a.x,
      dz = b.z - a.z,
      d2 = dx * dx + dz * dz;
    if (d2 >= (2 * R + skin) * (2 * R + skin)) return false;
    const d = Math.sqrt(d2),
      nx = d > 1e-10 ? dx / d : 1,
      nz = d > 1e-10 ? dz / d : 0;
    const overlap = 2 * R - d;
    if (overlap > 0) {
      this.maxOverlap = Math.max(this.maxOverlap, overlap);
      a.x -= nx * (overlap / 2 + 1e-9);
      a.z -= nz * (overlap / 2 + 1e-9);
      b.x += nx * (overlap / 2 + 1e-9);
      b.z += nz * (overlap / 2 + 1e-9);
    }
    const vn = (a.vx - b.vx) * nx + (a.vz - b.vz) * nz;
    if (vn <= 0) return overlap > 0;
    const j = (share * (1 + P.restitution) * vn) / 2;
    a.vx -= j * nx;
    a.vz -= j * nz;
    b.vx += j * nx;
    b.vz += j * nz;
    const tx = -nz,
      tz = nx,
      vt = (a.vx - b.vx) * tx + (a.vz - b.vz) * tz - R * (a.wy + b.wy),
      // Vertical slip from follow/draw roll: why rolling balls throw less than stunned ones.
      vv = R * ((a.wx + b.wx) * tx + (a.wz + b.wz) * tz),
      slip = det.hypot(vt, vv);
    if (slip > 1e-9) {
      const jf = Math.min(throwFriction(slip) * j, slip / 7),
        jt = (jf * vt) / slip,
        jv = (jf * vv) / slip;
      a.vx -= jt * tx;
      a.vz -= jt * tz;
      b.vx += jt * tx;
      b.vz += jt * tz;
      a.wy += (2.5 * jt) / R;
      b.wy += (2.5 * jt) / R;
      a.wx -= (2.5 * jv * tx) / R;
      a.wz -= (2.5 * jv * tz) / R;
      b.wx -= (2.5 * jv * tx) / R;
      b.wz -= (2.5 * jv * tz) / R;
    }
    if (vn > 0.015) this.emit("ball", a.id, vn, b.id);
    return true;
  }
  /** Whether the ball changed. */
  cushions(b: Ball) {
    if ((b.vx === 0 && b.vz === 0) || clearOfRails(b)) return false;
    let changed = false;
    for (const s of rails) {
      const { dx, dz, l2 } = s;
      const t = Math.max(
        0,
        Math.min(1, ((b.x - s.ax) * dx + (b.z - s.az) * dz) / l2),
      );
      const px = b.x - s.ax - t * dx,
        pz = b.z - s.az - t * dz;
      if (px * px + pz * pz > OUTSIDE2) continue;
      const d = det.hypot(px, pz);
      if (d >= R || d < 1e-10) continue;
      changed = true;
      const nx = px / d,
        nz = pz / d;
      b.x += nx * (R - d + 1e-9);
      b.z += nz * (R - d + 1e-9);
      const vn = b.vx * nx + b.vz * nz;
      if (vn >= 0) continue;
      const e = 0.87 - 0.07 * Math.min(1, Math.abs(vn) / 8),
        imp = -(1 + e) * vn;
      b.vx += imp * nx;
      b.vz += imp * nz;
      // Friction at the raised nose contact. r = R(−cosθ n + sinθ ŷ); slip directions are the
      // rail tangent t and s = sinθ n + cosθ ŷ, both with effective inverse mass 3.5 per unit mass.
      // The s term is what turns a rolling ball's topspin over; without it a rolling ball left
      // a rail with under a third of its speed.
      const tx = -nz,
        tz = nx,
        wn = b.wx * nx + b.wz * nz,
        wt = b.wx * tx + b.wz * tz,
        vt = b.vx * tx + b.vz * tz + R * (NOSE_COS * b.wy + NOSE_SIN * wn),
        vs = NOSE_SIN * (vn + imp / 2) - R * wt,
        slip = det.hypot(vt, vs);
      if (slip > 1e-9) {
        const jf = Math.min(P.cushionFriction * imp, slip / 3.5),
          jt = (jf * vt) / slip,
          js = (jf * vs) / slip;
        b.vx -= jt * tx + js * NOSE_SIN * nx;
        b.vz -= jt * tz + js * NOSE_SIN * nz;
        b.wy -= (2.5 * jt * NOSE_COS) / R;
        // Δω = r×F/I = −(2.5/R)·jt(cosθ ŷ + sinθ n) + (2.5/R)·js t
        b.wx += (2.5 * (js * tx - jt * NOSE_SIN * nx)) / R;
        b.wz += (2.5 * (js * tz - jt * NOSE_SIN * nz)) / R;
      }
      if (Math.abs(vn) > 0.015)
        this.emit("rail", b.id, -vn, undefined, s.jaw ? -1 : s.cushion);
    }
    return changed;
  }
  capture(b: Ball) {
    const x = Math.abs(b.x),
      z = Math.abs(b.z);
    const side = x < P.sideHalf - DROP.sideMouth * R && z > W + DROP.side * R;
    const corner =
      x + z > H + W - DROP.corner * R &&
      x > H - DROP.cornerReach * R &&
      z > W - DROP.cornerReach * R;
    if (side || corner) {
      b.pocketed = true;
      b.drop = 0;
      this.emit(
        "pocket",
        b.id,
        det.hypot(b.vx, b.vz),
        undefined,
        pocketIndex(b.x, b.z),
      );
      b.vx = b.vz = b.wx = b.wy = b.wz = 0;
    }
  }
  placeCue(x: number, z: number) {
    if (this.active || !Number.isFinite(x) || !Number.isFinite(z)) return false;
    if (Math.abs(x) > H - R || Math.abs(z) > W - R) return false;
    if (
      this.balls.some(
        (b) =>
          b.id !== 0 &&
          !b.pocketed &&
          det.hypot(b.x - x, b.z - z) < 2 * R + 0.001,
      )
    )
      return false;
    for (const s of rails) {
      const dx = s.bx - s.ax,
        dz = s.bz - s.az,
        t = Math.max(
          0,
          Math.min(
            1,
            ((x - s.ax) * dx + (z - s.az) * dz) / (dx * dx + dz * dz),
          ),
        );
      if (det.hypot(x - s.ax - t * dx, z - s.az - t * dz) < R) return false;
    }
    const b = this.balls.find((b) => b.id === 0)!;
    Object.assign(b, ball(0, x, z));
    return true;
  }
}
export function simulate(world: World, limit = 40) {
  let ticks = 0;
  while (world.active && ticks < limit / P.tick) {
    world.tick();
    ticks++;
  }
  return ticks;
}
/** Seeded layout from a date string: cue ball left, 1 ball right, two blockers. Same for everyone. */
function dailyLayout(key: string): Ball[] {
  let s = 2166136261;
  for (const c of key) s = Math.imul(s ^ c.charCodeAt(0), 16777619) >>> 0;
  const rand = () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
  const balls: Ball[] = [];
  const place = (id: number, x0: number, x1: number) => {
    for (let i = 0; i < 200; i++) {
      const x = x0 + rand() * (x1 - x0),
        z = (rand() - 0.5) * (2 * W - 6 * R);
      if (balls.every((b) => det.hypot(b.x - x, b.z - z) > 5 * R)) {
        balls.push(ball(id, x, z));
        return;
      }
    }
    balls.push(ball(id, (x0 + x1) / 2, 0));
  };
  place(0, -H + 4 * R, -H / 4);
  place(1, 0, H - 4 * R);
  place(8, -H / 2, H / 2);
  place(9, -H / 2, H / 2);
  return balls;
}
/** Venue trick-shot packs: two layouts per city, built around the city's table. */
const cityDrills: Record<string, Ball[]> = {
  // Lagos: bridge crossing — the 1 sits across the table, a long straight pot.
  "lagos-1": [ball(0, -H + 5 * R, -W / 2), ball(1, H / 2, W / 4)],
  // Lagos: lagoon kick — a blocker forces a one-cushion kick onto the 1.
  "lagos-2": [ball(0, -H / 2, 0), ball(9, -H / 4, 0), ball(1, H / 3, 0)],
  // London: thin cut along the rail to the corner.
  "london-1": [ball(0, -H / 3, W - 6 * R), ball(1, H - 7 * R, W - 2.2 * R)],
  // London: clock-face combo — cue on the 2, the 2 pots the 1.
  "london-2": [
    ball(0, -H / 2, 0.1),
    ball(2, 0, 0.1),
    ball(1, H / 2 - 2 * R, W / 2 + 0.05),
  ],
  // Paris: tower cut — a steep cut on the 1 into the side pocket.
  "paris-1": [ball(0, -H / 2, -W / 2), ball(1, R * 1.5, -W + 4 * R)],
  // Paris: evening run — three balls near three pockets.
  "paris-2": [
    ball(0, 0, 0),
    ball(1, H - 6 * R, W - 5 * R),
    ball(2, -H + 6 * R, -W + 5 * R),
    ball(3, 2 * R, W - 4 * R),
  ],
  // Tokyo: lantern draw — pot the 1 past the 8 by drawing back.
  "tokyo-1": [ball(0, -H / 4, 0), ball(1, H / 4, 0), ball(8, H / 4, -W / 2)],
  // Tokyo: gate shot — thread between two posts.
  "tokyo-2": [
    ball(0, -H / 2, 0),
    ball(10, 0, 5 * R),
    ball(11, 0, -5 * R),
    ball(1, H / 2, 0),
  ],
  // Dubai: desert length — the longest pot on the table.
  "dubai-1": [ball(0, -H + 3 * R, -W + 3 * R), ball(1, H - 5 * R, W - 5 * R)],
  // Dubai: skyline run — two pots in one visit.
  "dubai-2": [
    ball(0, -H / 3, 0),
    ball(1, H / 3, W / 3),
    ball(2, H / 2, -W / 2),
  ],
  // New York: Manhattan cut — the thinnest cut in the packs.
  "newyork-1": [ball(0, -H / 2, W / 2), ball(1, H - 4 * R, W - 2.3 * R)],
  // New York: city lights — pot the 1, 2 and 3 with the 8 in the way.
  "newyork-2": [
    ball(0, -H / 2, 0),
    ball(8, 0, 0),
    ball(1, H / 2, W / 2),
    ball(2, H / 2, -W / 2),
    ball(3, -H / 2, W / 2),
  ],
  // Cape Town: table top — the 1 waits in the jaws of the far side pocket.
  "capetown-1": [ball(0, -H / 2, W / 3), ball(1, 0.12, -W + 3 * R)],
  // Cape Town: lion's head — one ball by each far corner.
  "capetown-2": [
    ball(0, -H / 2, 0),
    ball(1, H - 5 * R, W - 5 * R),
    ball(2, H - 5 * R, -W + 5 * R),
  ],
  // Rio: cable car — a long pot down the rail.
  "rio-1": [ball(0, -H / 2, W - 4 * R), ball(1, H / 2, W - 3 * R)],
  // Rio: carnival run — three targets spread round the table, a decoy in the way.
  "rio-2": [
    ball(0, 0, 0),
    ball(1, -H + 6 * R, W - 6 * R),
    ball(2, H - 6 * R, -W + 6 * R),
    ball(3, H / 2, W - 4 * R),
    ball(9, -H / 2, -W / 2),
  ],
  // Cairo: pyramid point — a small pyramid of blockers stands before the 1.
  "cairo-1": [
    ball(0, -H / 2, -W / 2),
    ball(12, 0, 0),
    ball(13, 2 * R * 0.87, R),
    ball(14, 2 * R * 0.87, -R),
    ball(1, H - 8 * R, -W + 8 * R),
  ],
  // Cairo: desert stars — two pots at opposite ends.
  "cairo-2": [
    ball(0, -H / 3, W / 3),
    ball(1, H / 4, W - 5 * R),
    ball(2, -H + 7 * R, -W + 6 * R),
  ],
  // Mumbai: gateway — the 1 sits in the side pocket's jaws between two guards.
  "mumbai-1": [
    ball(0, 0.05, -W / 3),
    ball(12, 0.05 - 3.2 * R, W - 3 * R),
    ball(13, 0.05 + 3.2 * R, W - 3 * R),
    ball(1, 0.05, W - 2.5 * R),
  ],
  // Mumbai: monsoon combo — the 3 and the 1 line up on the corner.
  "mumbai-2": [ball(0, -H / 2, 0), ball(3, 0, 0), ball(1, H / 2, W / 4)],
  // Rome: arena cut — a fine cut down the long rail.
  "rome-1": [ball(0, -H / 2, -W / 4), ball(1, H - 8 * R, -W + 2.2 * R)],
  // Rome: seven hills — three corners to clear with the 8 in the middle.
  "rome-2": [
    ball(0, -H / 2, 0),
    ball(8, 0, 0),
    ball(1, H - 5 * R, W - 4 * R),
    ball(2, -H + 5 * R, W - 4 * R),
    ball(3, H - 5 * R, -W + 4 * R),
  ],
  // Sydney: harbour bridge — a long cut across the cloth.
  "sydney-1": [ball(0, -H + 5 * R, W / 2), ball(1, H / 3, -W / 4)],
  // Sydney: opera sails — three balls in a row across the table.
  "sydney-2": [
    ball(0, -H / 2, 0),
    ball(1, H / 3, -W / 2),
    ball(2, H / 3, 0),
    ball(3, H / 3, W / 2),
  ],
  // Singapore: marina draw — a side-pocket cut, then the near corner.
  "singapore-1": [
    ball(0, -H / 2, -W / 2),
    ball(1, 0, -W + 3 * R),
    ball(8, -H / 4, W / 3),
    ball(2, -H + 6 * R, -W + 5 * R),
  ],
  // Singapore: garden lights — one ball by every corner.
  "singapore-2": [
    ball(0, 0, 0),
    ball(1, -H + 5 * R, -W + 5 * R),
    ball(2, H - 5 * R, W - 5 * R),
    ball(3, -H + 5 * R, W - 5 * R),
    ball(4, H - 5 * R, -W + 5 * R),
  ],
  // Monaco: grand prix — the 1 rides the far end rail.
  "monaco-1": [ball(0, -H / 2, 0.1), ball(1, H - 2.5 * R, W / 2)],
  // Monaco: harbour run — five pots round the 8.
  "monaco-2": [
    ball(0, -H / 2, 0),
    ball(8, 0, 0),
    ball(1, H - 5 * R, W - 5 * R),
    ball(2, H - 5 * R, -W + 5 * R),
    ball(3, 0.06, W - 3 * R),
    ball(4, 0.06, -W + 3 * R),
    ball(5, -H + 5 * R, W - 5 * R),
  ],
};
export const cityDrillNames = Object.keys(cityDrills);
/** The daily drill uses a common UTC target for every player. Alternate near and far
 * zones so both aim and required stopping distance change at midnight. */
export function dailyTarget(date: string) {
  const day = Math.floor(Date.parse(date) / 86400000);
  const x = (day % 2 ? -0.11 : 0.3) + ((day * 31) % 19) * 0.014;
  const z = (day % 4 < 2 ? 1 : -1) * (0.095 + ((day * 23) % 17) * 0.01);
  return { x, z };
}
export const LUCKY = { x: 0, z: 0, rings: [0.06, 0.13, 0.22, 0.33] };
/** The ring the cue ball came to rest in, innermost first; -1 off the rings or in a pocket. */
export function luckyRing(b: Ball, target: { x: number; z: number } = LUCKY) {
  if (b.pocketed) return -1;
  const d = det.hypot(b.x - target.x, b.z - target.z);
  return LUCKY.rings.findIndex((r) => d <= r);
}
export function drill(name: string): Ball[] {
  if (name.startsWith("daily:")) return dailyLayout(name.slice(6));
  if (cityDrills[name]) return cityDrills[name].map((b) => ({ ...b }));
  if (name === "lucky") return [ball(0, -H / 2, 0)];
  if (name === "break") return rack(41);
  if (name === "finish") return [ball(0, 0, 0.36), ball(8, 0, 0.05)];
  if (name === "pocket")
    return [
      ball(0, 0, 0.36),
      ball(1, 0, 0.05),
      ball(9, 0.7, 0.15),
      ball(8, -0.7, -0.2),
    ];
  if (name === "cut")
    return [
      ball(0, -0.65, 0.25),
      ball(1, 0.42, -0.1),
      ball(9, 0.65, 0.25),
      ball(8, -0.2, -0.35),
    ];
  if (name === "spin") return [ball(0, -0.65, 0), ball(1, -0.1, 0)];
  return [
    ball(0, -0.6, 0.12),
    ball(1, 0.3, -0.25),
    ball(2, 0.6, 0.24),
    ball(3, -0.12, -0.38),
    ball(8, 0.7, -0.27),
    ball(10, -0.35, 0.32),
  ];
}
