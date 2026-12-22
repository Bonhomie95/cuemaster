import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { MongoClient } from "mongodb";
import { connect, guestToken, me } from "./liveClient";
import { playCpuMatch } from "./playCpu";
const base = process.env.TEST_API_URL || "http://127.0.0.1:4000";

async function players() {
  assert.match(process.env.TEST_MONGODB_DB!, /_qa$/);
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
/** A guest who has earned Paris (Call the 8): level 3 and two London wins. */
async function parisRegular(db: Awaited<ReturnType<typeof players>>) {
  const token = await guestToken();
  await db.players.updateOne(
    { _id: (await me(token)).id },
    { $set: { xp: 200, "venueWins.riviera": 2, coins: 0 } },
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
    const { match } = await start(4);
    assert.equal(match.rules, 1, "the table caps the client's rules tier");
    // Random opponents can lose by scratching on the 8 without the player
    // ever making a call. This fixture ends on the player's own called 8.
    const seed = 2;
    const opponent = { ...match.opponent, skill: 0.62, style: "safe" };
    const pinned = await db.players.updateOne(
      { _id: (await me(token)).id, "localMatch.id": match.id },
      { $set: { "localMatch.seed": seed, "localMatch.opponent": opponent } },
    );
    assert.equal(pinned.matchedCount, 1);
    const played = playCpuMatch(opponent, seed, match.rules);
    assert.equal(played.winner, 0);
    const finalAction = played.actions.at(-1);
    assert.ok(
      finalAction?.t === "shot" && finalAction.pocket === 3,
      "the final shot called the bottom left pocket",
    );
    const result = await call(`/local-matches/${match.id}/finish`, "POST", {
      outcome: "won",
      actions: played.actions,
    });
    assert.ok(result.verified, "the referee replays it under the same rules");
  } finally {
    await call("/me", "DELETE", { confirm: "DELETE" });
    await db.mongo.close();
  }
});
