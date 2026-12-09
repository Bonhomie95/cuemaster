import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { Session, seededRandom } from "../mobile/src/game/session";
import { makeCpu, planCpuShot, cpuPlacement } from "../mobile/src/game/cpu";
import * as m from "../mobile/src/physics/detmath";

// The computer plays a whole rack against itself, long enough that a last-bit difference
// anywhere in the simulation grows into a different game (on a real phone it took 17 shots).
function rack() {
  const s = new Session();
  s.cpu = makeCpu({}, 7);
  s.matchRules = true;
  s.rules = 2;
  s.rng = seededRandom(42);
  s.now = () => 0;
  s.reset("break");
  const mine = seededRandom(9);
  const settle = () => {
    let n = 0;
    while ((s.running || s.cpuTurn) && n++ < 20000) s.update(0.1);
  };
  for (let i = 0; i < 60 && !s.progress.finished; i++) {
    settle();
    if (s.progress.finished) break;
    if (s.placement) {
      const p = cpuPlacement(s.world.balls, s.headStringPlacement);
      if (p) s.placeCue(p.x, p.z);
    }
    const plan = planCpuShot(
      s.world.balls,
      s.progress,
      0.6,
      s.shots === 0,
      mine,
    );
    Object.assign(s, plan);
    s.shoot(plan.pocket ?? null);
  }
  settle();
  return {
    shots: s.shots,
    state: JSON.stringify([s.progress, s.world.balls, s.actions]),
  };
}

const engineOwn = [
  "sin",
  "cos",
  "tan",
  "asin",
  "acos",
  "atan",
  "atan2",
  "exp",
  "expm1",
  "log",
  "log1p",
  "log2",
  "log10",
  "pow",
  "hypot",
  "cbrt",
  "sinh",
  "cosh",
  "tanh",
] as const;

test("a rack plays out the same whatever the engine's own maths functions return", () => {
  const clean = rack();
  assert.ok(clean.shots >= 20, `a long rack (${clean.shots} shots)`);
  // Hermes on the phone and V8 on the referee disagree in the last bit; model that here.
  const own = engineOwn.map((k) => Math[k] as (...a: number[]) => number);
  engineOwn.forEach((k, i) => {
    (Math as any)[k] = (...a: number[]) => own[i](...a) * (1 + Number.EPSILON);
  });
  try {
    assert.equal(rack().state, clean.state);
  } finally {
    engineOwn.forEach((k, i) => ((Math as any)[k] = own[i]));
  }
});

test("nothing the referee loads uses `**` or the engine's own maths", () => {
  // Every app file the session reaches through relative imports, since the referee replays
  // racks with it: a call left here only on the phone's side today is one refactor from the
  // referee's.
  const own =
    /\bMath\.(sin|cos|tan|asin|acos|atan2?|exp|expm1|log1p|log2|log10|log|pow|hypot|cbrt|sinh|cosh|tanh)\b/;
  const seen = new Set<string>();
  const walk = (url: URL) => {
    if (seen.has(url.pathname)) return;
    seen.add(url.pathname);
    const code = readFileSync(url, "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/\/\/.*$/gm, "");
    const name = url.pathname.split("/src/")[1];
    assert.ok(!code.includes("**"), `${name} uses **`);
    assert.ok(!own.test(code), `${name} uses ${code.match(own)?.[0]}`);
    for (const [, spec] of code.matchAll(/from\s+"(\.{1,2}\/[^"]+)"/g)) {
      if (spec.endsWith(".json")) continue;
      const next = [".ts", ".tsx"]
        .map((ext) => new URL(spec + ext, url))
        .find((u) => existsSync(u));
      assert.ok(next, `${name} imports ${spec}, which was not found`);
      walk(next);
    }
  };
  walk(new URL("../mobile/src/game/session.ts", import.meta.url));
  for (const f of ["physics/engine.ts", "game/cpu.ts", "render/aimGuide.ts"])
    assert.ok(
      [...seen].some((p) => p.endsWith(f)),
      `the walk reached ${f}`,
    );
});

test("the shared maths stays within a last bit of the engine's own", () => {
  const view = new DataView(new ArrayBuffer(8));
  const bits = (x: number) => (view.setFloat64(0, x), view.getBigInt64(0));
  const near = (a: number, b: number) => {
    const d = bits(a) - bits(b);
    return Object.is(a, b) || (d >= -1n && d <= 1n);
  };
  const r = seededRandom(5);
  for (let i = 0; i < 20000; i++) {
    const x = (r() - 0.5) * 40,
      y = (r() - 0.5) * 40;
    assert.ok(near(m.sin(x), Math.sin(x)), `sin ${x}`);
    assert.ok(near(m.cos(x), Math.cos(x)), `cos ${x}`);
    assert.ok(near(m.atan2(y, x), Math.atan2(y, x)), `atan2 ${y} ${x}`);
    assert.ok(near(m.exp(x), Math.exp(x)), `exp ${x}`);
    // hypot is the engines' own algorithm, so it matches them exactly.
    assert.ok(Object.is(m.hypot(x, y), Math.hypot(x, y)), `hypot ${x} ${y}`);
    assert.ok(
      Object.is(m.hypot(x, y, x - y), Math.hypot(x, y, x - y)),
      `hypot3 ${x} ${y}`,
    );
    const p = r();
    assert.ok(near(m.pow(p, 1.45), Math.pow(p, 1.45)), `pow ${p}`);
  }
  assert.equal(m.atan2(0, -1), Math.PI);
  assert.equal(m.atan2(1, 0), Math.PI / 2);
  assert.ok(Object.is(m.sin(-0), -0));
  assert.equal(m.exp(0), 1);
  assert.ok(Number.isNaN(m.pow(-0.1, 1 / 1.45)));
  assert.equal(m.hypot(1, 2, 2), 3);
});
