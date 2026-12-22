import { test } from "node:test";
import assert from "node:assert/strict";
import { grabAim, dragAim, strokePower } from "../mobile/src/game/stroke";
import {
  DropClock,
  DROP_SECONDS,
  lip,
  pockets,
  sinkPose,
} from "../mobile/src/render/pockets";
import { eventState } from "../mobile/src/app/tournament";
import {
  AIM_BACK,
  AIM_HEIGHT,
  aimLookAhead,
  blocksAimCamera,
  cueElevation,
} from "../mobile/src/render/cuePose";
import { R } from "../mobile/src/physics/engine";
import { Session } from "../mobile/src/game/session";
test("cue drag preserves grip without flipping, honors the toggle and cannot cross turns", () => {
  const cue = { x: 0, z: 0 },
    grip = { x: -0.45, z: 0.01 };
  assert.equal(new Session().directCue, true);
  const drag = grabAim(cue, grip, 0, 1, true);
  assert.ok(drag?.shaft);
  assert.ok(Math.abs(dragAim(drag, cue, grip, 0, 1)) < 1e-10);
  const move = { x: -0.45, z: -0.01 };
  const newAngle = dragAim(drag, cue, move, 0, 1);
  assert.ok(newAngle > 0 && newAngle < 0.05);
  assert.equal(dragAim(drag, cue, move, 0, 2), 0);
  assert.equal(grabAim(cue, grip, 0, 1, false), null);
  const cloth = grabAim(cue, { x: 0, z: 0.5 }, 0, 1, false);
  assert.equal(cloth?.shaft, false);
  assert.equal(dragAim(cloth, cue, { x: 0, z: 0.5 }, 0, 1), Math.PI / 2);
});
test("pull increases continuously with fine control at low power and a full break", () => {
  assert.equal(strokePower(-1), 0);
  assert.ok(Math.abs(strokePower(0.5) - 0.38375) < 1e-10);
  for (let i = 1; i <= 100; i++)
    assert.ok(strokePower(i / 100) > strokePower((i - 1) / 100));
  assert.equal(strokePower(2), 1);
  assert.equal(strokePower(1, true), 0.2);
});
test("each pocket draws captured balls inward and below the cloth before hiding them", () => {
  for (const p of pockets) {
    const [x, z] = lip(p);
    const b = { x, z };
    const start = sinkPose(b, 0),
      mid = sinkPose(b, DROP_SECONDS / 2),
      end = sinkPose(b, DROP_SECONDS);
    assert.equal(start.x, x);
    assert.equal(start.z, z);
    assert.ok((mid.x - x) * p.nx + (mid.z - z) * p.nz > 0);
    assert.ok(start.y > mid.y && mid.y > end.y && end.y < 0);
    assert.ok(start.scale > mid.scale && mid.scale > end.scale);
    assert.ok(mid.opacity > 0 && mid.opacity < 1);
    assert.equal(end.opacity, 0);
  }
  const clock = new DropClock(),
    b = { id: 7, pocketed: true };
  clock.step([b], 1, false);
  assert.ok(clock.age(7) > 0 && clock.age(7) < DROP_SECONDS);
  clock.step([b], 0, true);
  assert.ok(clock.age(7) > DROP_SECONDS);
  b.pocketed = false;
  clock.step([b], 0.01, false);
  assert.equal(clock.age(7), 0);
});
test("a full event admits returning players within the scheduled window only", () => {
  const t = {
    id: "a",
    name: "Cup",
    subtitle: "",
    description: "",
    kind: "challenge",
    level: 1,
    reward: 0,
    currency: "coins",
    prize: "",
    rules: [],
    status: "open",
    startsAt: new Date(1000).toISOString(),
    endsAt: new Date(2000).toISOString(),
    registered: 2,
    maxPlayers: 2,
  };
  assert.equal(eventState(t, false, 999), "Upcoming");
  assert.equal(eventState(t, false, 1000), "Full");
  assert.equal(eventState(t, true, 1000), "Open");
  assert.equal(eventState({ ...t, locked: true }, true, 1000), "Paused");
  assert.equal(eventState(t, true, 2000), "Closed");
});

test("the low camera leaves the entire cue ball above the bottom controls", () => {
  for (const [height, bottom] of [
    [320, 70],
    [375, 61],
    [420, 56],
    [768, 40],
  ]) {
    const ahead = aimLookAhead(height, bottom, 19);
    const pitch = Math.atan2(AIM_HEIGHT, AIM_BACK + ahead);
    const center = Math.atan2(AIM_HEIGHT - R, AIM_BACK);
    const radius = Math.asin(R / Math.hypot(AIM_BACK, AIM_HEIGHT - R));
    const y = (angle: number) =>
      height *
      (0.5 + Math.tan(angle - pitch) / (2 * Math.tan((19 * Math.PI) / 360)));
    assert.ok(y(center + radius) <= height - bottom - 15);
    assert.ok(y(center - radius) > height * 0.48);
  }
});

test("raised cue cannot obscure the low camera on a rail shot", () => {
  for (const tip of [R * 0.5, R, R * 1.5]) {
    assert.equal(blocksAimCamera(cueElevation(-0.63, 0, 0, tip), tip), false);
    assert.equal(blocksAimCamera(cueElevation(-1.21, 0, 0, tip), tip), true);
  }
  assert.equal(blocksAimCamera(cueElevation(-0.2, -0.55, 0.4, R), R), true);
});
