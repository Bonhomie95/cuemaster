import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import {
  Session,
  seededRandom,
  replayMatch,
  perform,
} from "../mobile/src/game/session";

// 12 computer racks recorded on 14 Dec 2026 with the computer player the shipped apps run
// (Android 16, iPhone 23 and older). Each has the player's actions, the rack's result and a
// digest of the final table. The referee replays an old app's win this way, so the computer
// must still make exactly these moves, ball-in-hand placements included.
const racks: {
  opponent: any;
  seed: number;
  rules: number;
  actions: any[];
  finished: boolean;
  winner: number | null;
  digest: string;
  cpuPlacements: number;
}[] = JSON.parse(
  readFileSync(new URL("./fixtures/cpu-racks.json", import.meta.url), "utf8"),
);

test("the recorded racks include the computer taking ball in hand", () => {
  assert.equal(racks.length, 12);
  assert.ok(racks.reduce((n, r) => n + r.cpuPlacements, 0) >= 60);
});

test("racks from shipped apps replay exactly as they were played", () => {
  // The referee's own entry point for a few; the same loop below for every rack.
  for (const r of racks.slice(0, 3)) {
    const result = replayMatch(r.opponent, r.seed, r.actions, r.rules);
    assert.equal(result.finished, r.finished, `seed ${r.seed}`);
    assert.equal(result.winner, r.winner, `seed ${r.seed}`);
  }
  for (const r of racks) {
    // The referee's loop, keeping the table so the whole final position is compared.
    const s = new Session();
    s.cpu = r.opponent;
    s.matchRules = true;
    s.rules = r.rules;
    s.rng = seededRandom(r.seed);
    s.now = () => 0;
    s.reset("break");
    const settle = () => {
      let n = 0;
      while ((s.running || s.cpuTurn) && n++ < 20000) s.update(0.1);
    };
    for (const a of r.actions) {
      settle();
      if (s.progress.finished) break;
      perform(s, a);
    }
    settle();
    const digest = createHash("sha256")
      .update(JSON.stringify([s.progress, s.world.balls]))
      .digest("hex");
    assert.equal(digest, r.digest, `seed ${r.seed}`);
  }
});
