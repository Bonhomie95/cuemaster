import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  Session,
  seededRandom,
  replayMatch,
  perform,
} from "../mobile/src/game/session";
import {
  makeCpu,
  planCpuShot,
  planPlacement,
  cpuPlacement,
} from "../mobile/src/game/cpu";
import { houseTurn } from "../server/src/house";
import { ball, World, H, R, W } from "../mobile/src/physics/engine";
import { Progress } from "../mobile/src/game/progress";

/** Strike on a bare world and report what dropped. */
function play(balls: any[], shot: { angle: number; power: number }) {
  const w = new World(balls);
  const potted: number[] = [];
  w.strike(shot.angle, shot.power);
  for (let i = 0; i < 12000 && w.active; i++) {
    w.tick();
    for (const e of w.events) if (e.type === "pocket") potted.push(e.a);
    w.events = [];
  }
  return potted;
}

test("ball in hand goes behind a ball, where the strongest rival pots it", () => {
  const p = new Progress();
  p.turn = 1;
  p.groups = ["stripes", "solids"];
  for (let seed = 1; seed <= 8; seed++) {
    const balls = [
      ball(0, -H / 2, 0),
      ball(3, H * 0.55, W * 0.45),
      ball(12, -H * 0.2, -W * 0.5),
      ball(8, 0.1, -0.1),
    ];
    const spot = planPlacement(balls, p, false, 1, seededRandom(seed))!;
    assert.ok(spot, `seed ${seed}`);
    const w = new World(balls);
    assert.ok(w.placeCue(spot.x, spot.z));
    // A few millimetres clear of everything, so the phone's own check agrees.
    for (const [dx, dz] of [
      [0.003, 0],
      [-0.003, 0],
      [0, 0.003],
      [0, -0.003],
    ])
      assert.ok(new World(balls).placeCue(spot.x + dx, spot.z + dz));
    const placed = w.balls;
    const shot = planCpuShot(placed, p, 1, false, () => 0.5);
    assert.deepEqual(play(placed, shot), [3], `seed ${seed}`);
  }
});

test("behind the head string the computer's spot stays behind the line", () => {
  const p = new Progress();
  p.turn = 1;
  for (let seed = 1; seed <= 12; seed++) {
    const r = seededRandom(seed);
    const balls = [ball(0, 0, 0)];
    for (let id = 1; id < 16; id++)
      balls.push(ball(id, (r() * 0.9 + 0.05) * H, (r() - 0.5) * 1.6 * W));
    const spot = planPlacement(balls, p, true, r(), r);
    if (spot) {
      assert.ok(spot.x <= -H / 2 - 0.004, `seed ${seed}`);
      assert.ok(new World(balls).placeCue(spot.x, spot.z));
    }
  }
});

/** A device-side rack where the player fouls often, so the computer takes ball in hand. */
function foulyRack(placement: number, seed: number) {
  const s = new Session();
  s.cpu = makeCpu({}, seed, 0);
  s.matchRules = true;
  s.rules = 2;
  s.rng = seededRandom(seed);
  s.now = () => 0;
  s.botPlacement = placement;
  s.reset("break");
  const mine = seededRandom(seed + 99);
  let placedByPlan = 0;
  const settle = () => {
    let n = 0;
    while ((s.running || s.cpuTurn) && n++ < 20000) {
      const before = s.cpuTurn && s.placement;
      const expected = before
        ? planPlacement(
            s.world.balls,
            s.progress,
            s.headStringPlacement,
            s.cpu!.skill,
            seededRandom(0),
          )
        : null;
      s.update(0.1);
      if (before && !s.placement && expected) placedByPlan++;
    }
  };
  for (let i = 0; i < 30 && !s.progress.finished; i++) {
    settle();
    if (s.progress.finished) break;
    if (s.placement) {
      const pos = cpuPlacement(s.world.balls, s.headStringPlacement)!;
      s.placeCue(pos.x, pos.z);
    }
    if (i % 2) {
      Object.assign(s, { angle: mine() * 6.28, power: 0.4, side: 0, top: 0 });
      s.shoot(null);
    } else {
      const plan = planCpuShot(s.world.balls, s.progress, 0.4, false, mine);
      Object.assign(s, plan);
      s.shoot(plan.pocket ?? null);
    }
  }
  settle();
  return {
    actions: s.actions.map((a) => ({ ...a })),
    opponent: s.cpu!,
    digest: digest(s),
    winner: s.progress.finished,
    placedByPlan,
  };
}
const digest = (s: Session) =>
  createHash("sha256")
    .update(JSON.stringify([s.progress, s.world.balls]))
    .digest("hex");
function refereeTable(
  r: ReturnType<typeof foulyRack>,
  seed: number,
  placement: number,
) {
  const s = new Session();
  s.cpu = r.opponent;
  s.matchRules = true;
  s.rules = 2;
  s.rng = seededRandom(seed);
  s.now = () => 0;
  s.botPlacement = placement;
  s.reset("break");
  const settle = () => {
    let n = 0;
    while ((s.running || s.cpuTurn) && n++ < 20000) s.update(0.1);
  };
  try {
    for (const a of r.actions) {
      settle();
      if (s.progress.finished) break;
      perform(s, a);
    }
  } catch {
    return "refused";
  }
  settle();
  return digest(s);
}

test("a rack where the computer placed for a pot replays the same under its placement, and not under the old one", () => {
  const seed = 31;
  const r = foulyRack(1, seed);
  assert.ok(
    r.placedByPlan >= 2,
    `the computer placed for a pot ${r.placedByPlan} times`,
  );
  assert.equal(refereeTable(r, seed, 1), r.digest);
  assert.notEqual(refereeTable(r, seed, 0), r.digest);
  // The referee's own entry point agrees on the result.
  const result = replayMatch(r.opponent, seed, r.actions, 2, 1);
  assert.equal(result.finished, r.winner);
});

test("a house player's ball in hand is always accepted, and so is the shot after it", () => {
  let placements = 0;
  for (let k = 0; k < 40; k++) {
    // The server's table: no rival on it, both seats played through `perform`.
    const s = new Session();
    s.matchRules = true;
    s.rules = k % 5;
    s.now = () => 0;
    s.reset("break");
    const r = seededRandom(500 + k);
    for (let i = 0; i < 14 && !s.progress.finished; i++) {
      if (s.placement) {
        const place = houseTurn(s, 0.2 + (k % 8) * 0.1, "steady", r)!;
        assert.equal(place.t, "place");
        perform(s, place);
        placements++;
        const shot = houseTurn(s, 0.6, "steady", r)!;
        assert.equal(shot.t, "shot");
        perform(s, shot);
      } else
        perform(s, {
          t: "shot",
          angle: r() * 6.28,
          power: 0.25 + r() * 0.6,
          side: 0,
          top: 0,
        });
      let n = 0;
      while (s.running && n++ < 20000) s.update(0.1);
    }
  }
  assert.ok(placements >= 30, `${placements} placements`);
});

test("a rival's placement slides into place on screen and holds its cue meanwhile", () => {
  let now = 1000;
  const s = new Session();
  s.cpu = makeCpu({}, 3);
  s.matchRules = true;
  s.now = () => now;
  s.botPlacement = 1;
  s.reset("break");
  s.shots = 3;
  s.progress.turn = 1;
  // The player's foul left the cue ball out on the cloth; the rival brings it back.
  assert.ok(s.world.placeCue(0.2, 0.4));
  s.placement = true;
  s.resetTurnClock();
  const before = { ...s.world.balls.find((b) => b.id === 0)! };
  for (let i = 0; i < 80 && s.placement; i++) s.updateCpu(1 / 60);
  assert.equal(s.placement, false);
  const g = s.glidePoint()!;
  assert.ok(
    g && Math.abs(g.x - before.x) < 1e-9 && Math.abs(g.z - before.z) < 1e-9,
  );
  assert.ok(s.gliding);
  now += 400;
  const mid = s.glidePoint()!;
  const cue = s.world.balls.find((b) => b.id === 0)!;
  assert.ok(mid.x !== cue.x || mid.z !== cue.z);
  now += 400;
  assert.equal(s.glidePoint(), null);
  assert.ok(!s.gliding);
  // The computer still strikes its planned shot, a moment later than without a placement.
  for (let i = 0; i < 400 && !s.running; i++) s.updateCpu(1 / 60);
  assert.ok(s.running);
});
