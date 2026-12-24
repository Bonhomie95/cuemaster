import { test } from "node:test";
import assert from "node:assert/strict";
import {
  H,
  W,
  LUCKY,
  dailyTarget,
  luckyRing,
  ball,
} from "../../mobile/src/physics/engine";
import { replayLucky } from "../src/verify";
import { DAILY } from "../src/daily";
const base = process.env.TEST_API_URL || "http://127.0.0.1:4000";
function bullseye(day: string) {
  const { x, z } = dailyTarget(day);
  const angle = Math.atan2(z, x + H / 2);
  let lo = 0.001,
    hi = 0.2;
  for (let i = 0; i < 12; i++) {
    const shot = { angle, power: (lo + hi) / 2, side: 0, top: 0 };
    const r = replayLucky(shot, day);
    if (r.ring === 0) return shot;
    if (r.x < x) lo = shot.power;
    else hi = shot.power;
  }
  throw new Error("Unreachable target " + day);
}
test("Daily Aim varies aim and stopping distance, remains on the cloth and is reproducible", () => {
  const outer = LUCKY.rings.at(-1)!;
  let last: ReturnType<typeof bullseye> | undefined;
  for (let i = 0; i < 48; i++) {
    const day = new Date(Date.UTC(2026, 11, 1 + i)).toISOString().slice(0, 10);
    const t = dailyTarget(day);
    assert.ok(Math.abs(t.x) + outer < H && Math.abs(t.z) + outer < W);
    assert.equal(luckyRing({ ...ball(0, t.x, t.z), pocketed: true }, t), -1);
    const shot = bullseye(day);
    assert.deepEqual(replayLucky(shot, day), replayLucky({ ...shot }, day));
    if (last) assert.notEqual(replayLucky(last, day).ring, 0);
    last = shot;
  }
});
async function guest() {
  const created = await fetch(base + "/auth/guest", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ adultConfirmed: true }),
  }).then((r) => r.json());
  const call = (path: string, method = "GET", body?: unknown) =>
    fetch(base + path, {
      method,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${created.token}`,
        "X-CueMaster-Competition": "3",
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    }).then(async (r) => ({
      status: r.status,
      body: r.status === 204 ? null : await r.json(),
    }));
  return { id: created.player.id as string, call };
}

test("only one verified attempt counts, even on simultaneous submissions", async () => {
  const { call } = await guest();
  try {
    const board = (await call("/me/today")).body;
    const day = board.date,
      shot = bullseye(day);
    const send = (d: string) => call("/me/lucky", "POST", { day: d, shot });
    assert.deepEqual(board.lucky.target, dailyTarget(day));
    assert.equal(board.lucky.free, 1);
    assert.equal(board.spin, undefined);
    assert.deepEqual(board.slots, { held: 0, max: 4 });
    assert.equal((await send("2000-01-01")).status, 409);
    const results = await Promise.all([send(day), send(day)]);
    assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
    const result = results.find((r) => r.status === 200)!.body;
    assert.equal(result.ring, 0);
    assert.deepEqual(result.target, board.lucky.target);
    assert.equal(result.granted.coins, DAILY.lucky.prizes[0].reward.coins);
    assert.equal(result.today.lucky.free, 0);
  } finally {
    await call("/me", "DELETE", { confirm: "DELETE" });
  }
});
