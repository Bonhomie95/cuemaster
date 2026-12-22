import { test } from "node:test";
import assert from "node:assert/strict";
import { MongoClient } from "mongodb";
import { recoverInterruptedRacks } from "../src/freePlay";

test("the free-play upgrade restores unfinished balances once and leaves settled racks alone", async () => {
  const name = process.env.TEST_MONGODB_DB!;
  assert.match(name, /_qa$/);
  const client = await new MongoClient(process.env.TEST_MONGODB_URI!).connect();
  const db = client.db(name);
  const users = db.collection<any>("players"),
    matches = db.collection<any>("liveMatches");
  const ids = ["upgrade-a", "upgrade-b", "upgrade-c"];
  const before = new Date(2000);
  try {
    await users.insertMany([
      { _id: ids[0], coins: 50, localMatch: { status: "active", entry: 50 } },
      {
        _id: ids[1],
        coins: 100,
        localMatch: { status: "ended", entry: 50 },
        restoredRacks: ["upgrade-live"],
      },
      { _id: ids[2], coins: 200 },
    ]);
    const rack = {
      players: ids,
      entry: 20,
      status: "active",
      startedAt: new Date(1000),
    };
    await matches.insertMany([
      { ...rack, _id: "upgrade-live" },
      { ...rack, _id: "upgrade-done", status: "ended" },
      { ...rack, _id: "upgrade-new", startedAt: new Date(3000) },
      { ...rack, _id: "upgrade-free", entry: 0 },
    ]);
    await Promise.all([
      recoverInterruptedRacks(db, before),
      recoverInterruptedRacks(db, before),
    ]);
    await recoverInterruptedRacks(db, before);
    const players = await users
      .find({ _id: { $in: ids } })
      .sort({ _id: 1 })
      .toArray();
    assert.deepEqual(
      players.map((p) => p.coins),
      [120, 100, 220],
    );
    assert.deepEqual(players[0].localMatch, { status: "active" });
    assert.equal(players[1].localMatch.entry, 50);
    for (const [id, state] of Object.entries({
      live: "void",
      done: "ended",
      new: "active",
      free: "void",
    }))
      assert.equal(
        (await matches.findOne({ _id: "upgrade-" + id })).status,
        state,
      );
  } finally {
    await users.deleteMany({ _id: { $in: ids } });
    await matches.deleteMany({
      _id: {
        $in: ["upgrade-live", "upgrade-done", "upgrade-new", "upgrade-free"],
      },
    });
    await client.close();
  }
});
