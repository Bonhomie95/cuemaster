import assert from "node:assert/strict";
import test from "node:test";
import { landscapeBox } from "../mobile/src/app/landscapeBox";

test("a wide window is used whole", () => {
  for (const [width, height] of [
    [844, 390],
    [640, 360],
    [1180, 820],
  ])
    assert.deepEqual(landscapeBox({ width, height }), {
      width,
      height,
      scale: 1,
    });
});
test("an upright window gets a landscape band that fits inside it", () => {
  for (const [width, height] of [
    [820, 1180],
    [410, 820],
    [390, 844],
    [700, 701],
  ]) {
    const box = landscapeBox({ width, height });
    assert.ok(box.width >= 667 && box.height < box.width);
    assert.ok(Math.abs(box.width * box.scale - width) < 0.01);
    assert.ok(box.height * box.scale <= height);
  }
});
