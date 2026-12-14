import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { playCpuMatch } from "./playCpu";
const base = process.env.TEST_API_URL || "http://127.0.0.1:4000";
test("a computer rack keeps the ball-in-hand placement its app plays, and its wins verify under it", async () => {
  let token = "";
  const call = async (path: string, method = "GET", body?: unknown) => {
    const r = await fetch(base + path, {
      method,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: r.status, body: r.status === 204 ? null : await r.json() };
  };
  token = (await call("/auth/guest", "POST", { adultConfirmed: true })).body
    .token;
  try {
    // The player fouls straight after the break, so the rival takes ball in hand under the
    // new placement; the referee must replay it the same way for the win to verify.
    let verified = false;
    for (let i = 0; i < 4 && !verified; i++) {
      const started = await call("/local-matches/start", "POST", {
        venueId: "heritage",
        requestId: randomUUID(),
        mode: "cpu",
        // A newer app's number is capped at the newest placement the server knows.
        placement: 7,
      });
      if (started.status !== 201) break;
      const m = started.body.match;
      assert.equal(m.placement, 1);
      const played = playCpuMatch(m.opponent, m.seed, 0, 1, true);
      assert.ok(played.placedByPlan > 0, "the rival placed for a pot");
      const finished = await call(`/local-matches/${m.id}/finish`, "POST", {
        outcome: played.winner === 0 ? "won" : "lost",
        actions: played.actions,
      });
      assert.equal(finished.status, 200, JSON.stringify(finished.body));
      if (played.winner === 0)
        assert.ok(finished.body.verified, "a played-out win verifies");
      verified = !!finished.body.verified;
    }
    assert.ok(verified, "the player won a rack within four tries");
  } finally {
    await call("/me", "DELETE", { confirm: "DELETE" });
  }
});
