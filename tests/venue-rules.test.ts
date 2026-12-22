import { showPocket } from "../mobile/src/render/pockets";
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { Progress } from "../mobile/src/game/progress";
import {
  Session,
  perform,
  replayMatch,
  seededRandom,
} from "../mobile/src/game/session";
import { planCpuShot, cpuPlacement, personas } from "../mobile/src/game/cpu";
import { World, ball, H, W } from "../mobile/src/physics/engine";
import { localWinner } from "../mobile/src/game/localMatch";

const SOLIDS = [1, 2, 3, 4, 5, 6, 7];
/** Player 0 on solids; `cleared` solids already down, the last of them in pocket `last`. */
function table(rules: number, cleared = SOLIDS, last = 2) {
  const p = new Progress();
  p.strict = true;
  p.rules = rules;
  p.groups = ["solids", "stripes"];
  p.returned = [...cleared];
  cleared.forEach(
    (id, i) => (p.pocketOf[id] = i === cleared.length - 1 ? last : 0),
  );
  return p;
}
const hit = (p: Progress, id: number) =>
  p.contact({ type: "ball", a: 0, b: id, speed: 1, time: 0 });

test("Classic ignores calls: a ball in any pocket keeps the table", () => {
  const p = table(0, [1, 2]);
  p.begin(0);
  hit(p, 3);
  p.pocket(3, 5);
  p.finish(false);
  assert.equal(p.turn, 0);
  assert.deepEqual(p.uncalled, []);
});

test("Call the 8: the called pocket wins, any other pocket or no call loses", () => {
  const win = table(1);
  win.begin(5);
  hit(win, 8);
  win.pocket(8, 5);
  win.finish(false);
  assert.equal(localWinner(win), 0);
  for (const call of [2, null]) {
    const p = table(1);
    p.begin(call);
    hit(p, 8);
    p.pocket(8, 5);
    p.finish(false);
    assert.equal(p.foul, "8 ball in the wrong pocket");
    assert.equal(localWinner(p), 1);
  }
});

test("Call the 8 leaves ordinary pots alone", () => {
  const p = table(1, [1, 2]);
  p.begin(null);
  hit(p, 3);
  p.pocket(3, 4);
  p.finish(false);
  assert.equal(p.turn, 0);
});

test("Call every pocket: only the called pocket keeps the table; the rest stay down", () => {
  const keep = table(2, [1, 2]);
  keep.begin(0);
  hit(keep, 3);
  keep.pocket(3, 0);
  keep.finish(false);
  assert.equal(keep.turn, 0);
  const pass = table(2, [1, 2]);
  pass.begin(0);
  hit(pass, 3);
  pass.pocket(3, 5);
  pass.finish(false);
  assert.equal(pass.turn, 1);
  assert.equal(pass.foul, "", "a slop pot is not a foul: no ball in hand");
  assert.deepEqual(pass.uncalled, [3]);
  assert.ok(pass.returned.includes(3));
});

test("Call every pocket: on an open table only the called pocket's ball claims a group", () => {
  const p = new Progress();
  p.strict = true;
  p.rules = 2;
  p.begin(1);
  hit(p, 9);
  p.pocket(9, 4);
  p.pocket(2, 1);
  p.finish(false);
  assert.deepEqual(p.groups, ["solids", "stripes"]);
  assert.equal(p.turn, 0);
});

test("Call every pocket: balls on the break count wherever they drop", () => {
  const p = new Progress();
  p.strict = true;
  p.rules = 2;
  p.begin(null);
  hit(p, 1);
  p.pocket(3, 5);
  p.pocket(10, 1);
  p.finish(true);
  assert.equal(p.turn, 0);
  assert.equal(p.foul, "");
  assert.deepEqual(p.uncalled, []);
});

test("Last pocket: the 8 goes where the shooter's last ball went", () => {
  const p = table(3, SOLIDS, 2);
  assert.equal(p.lastPocket(), 2);
  p.begin(2);
  hit(p, 8);
  p.pocket(8, 2);
  p.finish(false);
  assert.equal(localWinner(p), 0);
  const q = table(3, SOLIDS, 2);
  q.begin(4);
  hit(q, 8);
  q.pocket(8, 4);
  q.finish(false);
  assert.equal(q.foul, "8 ball in the wrong pocket");
});

test("Bank the 8: only a cushion that is not the pocket's own counts", () => {
  const rail = (p: Progress, at: number) =>
    p.contact({ type: "rail", a: 8, speed: 1, time: 1, at });
  // Bottom-right corner (5): its own cushions are bottom (1) and right (3).
  for (const [at, banked] of [
    [0, true],
    [2, true],
    [1, false],
    [3, false],
    [-1, false],
  ] as const) {
    const p = table(4);
    p.begin(5);
    hit(p, 8);
    rail(p, at);
    p.pocket(8, 5);
    p.finish(false);
    assert.equal(localWinner(p), banked ? 0 : 1, `cushion ${at}`);
    if (!banked) assert.equal(p.foul, "8 ball not banked");
  }
});

test("the engine says which pocket a ball dropped in and marks jaws apart from cushions", () => {
  const drop = (x: number, z: number, angle: number) => {
    const w = new World([ball(0, x, z)]);
    w.strike(angle, 0.35);
    const seen: { type: string; at?: number }[] = [];
    for (let n = 0; n < 240 * 10 && w.active; n++) {
      w.tick();
      seen.push(...w.events);
      w.events.length = 0;
    }
    return seen;
  };
  const corner = drop(H - 0.25, W - 0.25, Math.PI / 4);
  assert.equal(corner.find((e) => e.type === "pocket")?.at, 5);
  const side = drop(0, -W + 0.3, -Math.PI / 2);
  assert.equal(side.find((e) => e.type === "pocket")?.at, 1);
  const bounce = drop(-H + 0.4, 0, Math.PI);
  assert.equal(bounce.find((e) => e.type === "rail")?.at, 2);
});

/** A match table with player 0 on the 8: every solid down, the 8 and the stripes left. */
function onTheEight(rules: number) {
  const s = new Session();
  s.matchRules = true;
  s.rules = rules;
  s.now = () => 0;
  s.reset("break");
  for (const b of s.world.balls) if (SOLIDS.includes(b.id)) b.pocketed = true;
  Object.assign(
    s.world.balls.find((b) => b.id === 0)!,
    ball(0, -H / 2, 0),
  );
  Object.assign(
    s.world.balls.find((b) => b.id === 8)!,
    ball(8, H / 2, 0.25),
  );
  s.progress.groups = ["solids", "stripes"];
  s.progress.returned = [...SOLIDS];
  s.shots = 1;
  return s;
}

test("a player cannot shoot the 8 uncalled; the call rides in the shot and replays", () => {
  const s = onTheEight(1);
  s.angle = Math.PI / 2; // into the side cushion: no object ball ahead, so nothing is auto-called
  s.power = 0.3;
  assert.equal(s.calledPocket, null);
  s.shoot();
  assert.equal(s.running, false, "blocked until a pocket is called");
  s.placement = true;
  assert.equal(
    s.callPocket(5),
    false,
    "a tap with the cue ball in hand places it",
  );
  s.placement = false;
  assert.ok(s.callPocket(5));
  assert.equal(s.calledPocket, 5);
  s.shoot();
  assert.equal(s.running, true);
  const shot = s.actions.at(-1)!;
  assert.equal(shot.t === "shot" && shot.pocket, 5);
  assert.equal(s.progress.called, 5);
  // The referee plays the recorded call, never a fresh guess.
  const r = onTheEight(1);
  perform(r, shot);
  assert.equal(r.progress.called, 5);
  assert.throws(() => perform(onTheEight(1), { ...shot, pocket: 6 } as any));
});

test("the aim line calls the pocket it sends the object ball to", () => {
  const s = onTheEight(2);
  const eight = s.world.balls.find((b) => b.id === 8)!;
  // Straight at the 8 from the left: it runs on towards the right cushion between the corners.
  s.angle = Math.atan2(eight.z, eight.x + H / 2);
  assert.equal(s.calledPocket, null);
  // Aim the 8 at the bottom-right corner: ghost ball behind it on the pocket line.
  const d = Math.hypot(H - eight.x, W - eight.z),
    gx = eight.x - ((H - eight.x) / d) * 0.0572,
    gz = eight.z - ((W - eight.z) / d) * 0.0572;
  s.angle = Math.atan2(gz, gx + H / 2);
  assert.equal(s.calledPocket, 5);
  assert.deepEqual(s.pocketCall, { index: 5, kind: "auto" });
});

test("computer self-play finishes racks at every seated tier and the referee agrees", () => {
  for (const rules of [1, 2, 3])
    for (let seed = 1; seed <= 3; seed++) {
      const p = personas[seed % personas.length];
      const opponent = {
        name: p.name,
        avatar: 0,
        kind: "cpu" as const,
        skill: 0.6,
        tier: "Club",
        style: p.style,
      };
      const s = new Session();
      s.cpu = opponent;
      s.matchRules = true;
      s.rules = rules;
      s.rng = seededRandom(seed * 7919);
      s.now = () => 0;
      s.reset("break");
      const mine = seededRandom(seed * 104729);
      const settle = () => {
        for (let n = 0; (s.running || s.cpuTurn) && n < 20000; n++)
          s.update(0.1);
      };
      for (let turn = 0; turn < 150 && !s.progress.finished; turn++) {
        settle();
        if (s.progress.finished) break;
        if (s.placement) {
          const pos = cpuPlacement(s.world.balls, s.headStringPlacement);
          assert.ok(pos && s.placeCue(pos.x, pos.z));
        }
        Object.assign(
          s,
          planCpuShot(s.world.balls, s.progress, 0.8, s.shots === 0, mine),
        );
        s.shoot();
        assert.ok(
          s.running,
          `tier ${rules} seed ${seed}: the planner's shot was refused`,
        );
        settle();
      }
      assert.ok(
        s.progress.finished,
        `tier ${rules} seed ${seed} never finished`,
      );
      const r = replayMatch(opponent, seed * 7919, s.actions, rules);
      assert.deepEqual(r, {
        finished: true,
        winner: localWinner(s.progress),
      });
    }
});

/**
 * Old apps plan the computer rival on the phone and the referee replays it with this code, so
 * Classic must stay bit for bit what it was. A deliberate physics or planner change updates the
 * fingerprint, and has to ship knowing that racks in progress on older apps stop verifying.
 * The simulation runs on the shared maths in physics/detmath.ts, so every engine and chip
 * gives this one fingerprint: CI on x64 Linux and a Mac on arm64 check the same value.
 */
const CLASSIC =
  "0192ee0247fd1710a5c2252cebf69cce47dc25e8d011a0d9ad34bb2f8f0aa36c";
test("Classic play is unchanged, bit for bit", () => {
  const log: unknown[] = [];
  for (let seed = 1; seed <= 6; seed++) {
    const p = personas[seed % personas.length];
    const s = new Session();
    s.cpu = {
      name: p.name,
      avatar: 0,
      kind: "cpu",
      skill: 0.3 + seed * 0.1,
      tier: "Club",
      style: p.style,
    };
    s.matchRules = true;
    s.rng = seededRandom(seed * 7919);
    s.now = () => 0;
    s.reset("break");
    const mine = seededRandom(seed * 104729);
    const settle = () => {
      for (let n = 0; (s.running || s.cpuTurn) && n < 20000; n++) s.update(0.1);
    };
    for (let turn = 0; turn < 120 && !s.progress.finished; turn++) {
      settle();
      if (s.progress.finished) break;
      if (s.placement) {
        const pos = cpuPlacement(s.world.balls, s.headStringPlacement);
        if (!pos || !s.placeCue(pos.x, pos.z)) break;
      }
      Object.assign(
        s,
        planCpuShot(
          s.world.balls,
          s.progress,
          0.5 + seed * 0.07,
          s.shots === 0,
          mine,
          p.style,
        ),
      );
      s.shoot();
      settle();
    }
    log.push(
      s.actions,
      s.world.balls.map((b) => [b.id, b.x, b.z, b.pocketed]),
    );
  }
  const digest = createHash("sha256").update(JSON.stringify(log)).digest("hex");
  assert.equal(digest, CLASSIC, "Classic changed");
});

test("only the called pocket stays lit, including after a change or stroke", () => {
  const s = onTheEight(1);
  const visible = () =>
    [0, 1, 2, 3, 4, 5].filter((i) => showPocket(s.pocketCall, i));
  s.aim(Math.PI / 2);
  assert.equal(visible().length, 6);
  assert.ok(s.callPocket(2));
  assert.deepEqual(visible(), [2]);
  assert.ok(s.callPocket(4));
  assert.deepEqual(visible(), [4]);
  s.callPocket(4);
  assert.equal(visible().length, 6);
  s.callPocket(0);
  s.power = 0.3;
  s.shoot();
  assert.deepEqual(visible(), [0]);
  s.progress.finished = true;
  assert.deepEqual(visible(), []);
  const last = onTheEight(3);
  last.progress.pocketOf[7] = 3;
  assert.deepEqual(last.pocketCall, { index: 3, kind: "last" });
  assert.equal(last.callPocket(2), false);
  assert.equal(last.pocketCall?.index, 3);
});
