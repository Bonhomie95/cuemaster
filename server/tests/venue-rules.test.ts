import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { MongoClient } from "mongodb";
import { connect, guestToken, me } from "./liveClient";
import { playCpuMatch } from "./playCpu";
const base = process.env.TEST_API_URL || "http://127.0.0.1:4000";

async function players() {
  const mongo = await new MongoClient(
    process.env.TEST_MONGODB_URI || "mongodb://127.0.0.1:27028",
  ).connect();
  return {
    mongo,
    players: mongo
      .db(process.env.TEST_MONGODB_DB || "cuemaster")
      .collection<any>("players"),
  };
}
/** A guest who has earned Paris (Call the 8): level 3, two London wins and coins to enter. */
async function parisRegular(db: Awaited<ReturnType<typeof players>>) {
  const token = await guestToken();
  await db.players.updateOne(
    { _id: (await me(token)).id },
    { $set: { xp: 200, "venueWins.riviera": 2, coins: 20_000 } },
  );
  return token;
}

test("an online table plays its venue's rules only when both phones know them", async () => {
  const db = await players();
  const sockets: Awaited<ReturnType<typeof connect>>[] = [];
  try {
    const [ta, tb, tc, td] = await Promise.all(
      [0, 1, 2, 3].map(() => parisRegular(db)),
    );
    const pair = async (x: (typeof sockets)[number], y: typeof x) => {
      x.send({ t: "queue", venueId: "regent" });
      await x.next("queued");
      y.send({ t: "queue", venueId: "regent" });
      return Promise.all([x.next("match"), y.next("match")]);
    };
    const a = await connect(ta, { rules: 4 }),
      b = await connect(tb, { rules: 4 });
    sockets.push(a, b);
    const [ma, mb] = await pair(a, b);
    assert.equal(ma.rules, 1, "Paris plays Call the 8");
    assert.equal(mb.rules, 1);
    // A called pocket rides in the shot; the server refuses a pocket that does not exist.
    const breaker = ma.seat === 0 ? a : b;
    const shot = { t: "shot", angle: 0, power: 1, side: 0, top: 0 };
    breaker.send({ t: "act", action: { ...shot, pocket: 6 } });
    assert.equal((await breaker.next("error")).message, "Invalid message.");
    breaker.send({ t: "act", action: { ...shot, pocket: 5 } });
    assert.equal((await a.next("act")).seq, 1);

    // An app from before the rules tiers says nothing in its hello: the table stays Classic.
    const c = await connect(tc),
      d = await connect(td, { rules: 4 });
    sockets.push(c, d);
    const [mc, md] = await pair(c, d);
    assert.equal(mc.rules, 0);
    assert.equal(md.rules, 0);
  } finally {
    sockets.forEach((s) => s.ws.close());
    await db.mongo.close();
  }
});

test("a computer match at a rules venue records the tier and verifies a rack with called pockets", async () => {
  const db = await players();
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
    const result = r.status === 204 ? null : await r.json();
    assert.ok(r.ok, JSON.stringify(result));
    return result;
  };
  try {
    token = await parisRegular(db);
    const start = (rules?: number) =>
      call("/local-matches/start", "POST", {
        venueId: "regent",
        requestId: randomUUID(),
        mode: "cpu",
        ...(rules === undefined ? {} : { rules }),
      });
    const old = await start();
    assert.equal(old.match.rules, 0, "an older app plays Classic");
    await call(`/local-matches/${old.match.id}/finish`, "POST", {
      outcome: "lost",
    });
    let verified = false;
    for (let i = 0; i < 6 && !verified; i++) {
      const { match } = await start(4);
      assert.equal(
        match.rules,
        1,
        "the table's tier, capped by what the app plays",
      );
      const played = playCpuMatch(match.opponent, match.seed, match.rules);
      const result = await call(`/local-matches/${match.id}/finish`, "POST", {
        outcome: played.winner === 0 ? "won" : "lost",
        actions: played.actions,
      });
      if (played.winner !== 0) continue;
      assert.ok(
        played.actions.some((a: any) => a.pocket !== undefined),
        "the winning 8 was called",
      );
      assert.ok(result.verified, "the referee replays it under the same rules");
      verified = true;
    }
    assert.ok(verified, "the planner won a rack within six tries");
  } finally {
    await call("/me", "DELETE", { confirm: "DELETE" });
    await db.mongo.close();
  }
});
