// @env HOUSE_WAIT_MS=1500 NET_QUIET_MS=1000 LIVE_RETURN_MS=3000
import { test } from "node:test";
import assert from "node:assert/strict";
import { Session, perform } from "../../mobile/src/game/session";
import { MongoClient } from "mongodb";
import { recoverInterruptedRacks } from "../src/freePlay";
import { guestToken as guest, me, connect, meet } from "./liveClient";
const base = process.env.TEST_API_URL || "http://127.0.0.1:4000";

test("two apps that cannot show an entry are matched and refereed for free", async () => {
  const [ta, tb] = [await guest(), await guest()];
  const [a, b] = [await connect(ta), await connect(tb)];
  a.send({ t: "queue", venueId: "heritage" });
  await a.next("queued");
  b.send({ t: "queue", venueId: "heritage" });
  const [ma, mb] = await Promise.all([a.next("match"), b.next("match")]);
  assert.equal(ma.id, mb.id);
  assert.equal(ma.pot, 0);
  assert.notEqual(ma.seat, mb.seat);
  assert.equal(ma.opponent.id, (await me(tb)).id);
  assert.equal((await me(ta)).coins, 1000);
  assert.equal((await me(tb)).coins, 1000);

  const breaker = ma.seat === 0 ? a : b,
    waiter = ma.seat === 0 ? b : a;
  // Only the player holding the table may act.
  waiter.send({
    t: "act",
    action: { t: "shot", angle: 0, power: 0.9, side: 0, top: 0 },
  });
  const reject = await waiter.next("reject");
  assert.match(reject.message, /not your turn/);
  assert.equal(reject.seq, 0);

  const breakShot = { t: "shot", angle: 0, power: 1, side: 0, top: 0 };
  breaker.send({ t: "act", action: breakShot });
  const [ua, ub] = await Promise.all([a.next("act"), b.next("act")]);
  assert.equal(ua.seq, 1);
  assert.deepEqual(ua.state, ub.state, "both players get the same table");
  // The server ran the same engine a phone runs: replaying the break here gives its table.
  const local = new Session();
  local.matchRules = true;
  local.now = () => 0;
  local.reset("break");
  perform(local, breakShot as any);
  while (local.running) local.update(0.1);
  assert.ok(local.matches(ua.state), "a phone reaches the server's table");

  // Whoever holds the table resigns. Only progress changes.
  const holder = ua.state.progress.turn === ma.seat ? a : b;
  const other = holder === a ? b : a;
  holder.send({ t: "resign" });
  const [endHolder, endOther] = await Promise.all([
    holder.next("end"),
    other.next("end"),
  ]);
  assert.equal(endOther.trophies, 24);
  const [holderToken, otherToken] = holder === a ? [ta, tb] : [tb, ta];
  assert.equal((await me(otherToken)).coins, 1000);
  // A public win counts toward the next table; the loser's count does not move.
  assert.equal((await me(otherToken)).venueWins.heritage, 1);
  assert.equal((await me(holderToken)).venueWins.heritage, undefined);
  assert.equal((await me(otherToken)).trophies, 24);
  assert.equal((await me(holderToken)).coins, 1000);
  assert.equal((await me(holderToken)).stats.onlineLosses, 1);

  // A rematch needs both players and remains free.
  a.send({ t: "rematch" });
  await b.next("rematch");
  b.send({ t: "rematch" });
  const [ra, rb] = await Promise.all([a.next("match"), b.next("match")]);
  assert.equal(ra.id, rb.id);
  assert.notEqual(ra.id, ma.id);
  assert.equal((await me(otherToken)).coins, 1000);

  // A dropped player can come back to the same table.
  b.ws.close();
  const away = await a.next("opponent");
  assert.equal(away.status, "away");
  const b2 = await connect(tb);
  const resumed = await b2.next("match");
  assert.equal(resumed.id, ra.id);
  assert.equal(resumed.seq, 0);
  assert.ok(resumed.state.balls.length === 16);
  assert.equal((await a.next("opponent")).status, "back");
  b2.send({ t: "resign" });
  await Promise.all([a.next("end"), b2.next("end")]);
  a.ws.close();
  b2.ws.close();
});

test("a private room pairs friends by code and checks the entry", async () => {
  const [ta, tb] = [await guest(), await guest()];
  const [a, b] = [await connect(ta), await connect(tb)];
  a.send({ t: "room", venueId: "heritage" });
  const room = await a.next("room");
  assert.match(room.code, /^[A-Z2-9]{5}$/);
  b.send({ t: "join", code: "ZZZZZ" });
  assert.match((await b.next("error")).message, /expired/);
  // A venue above the player's level is refused before anyone is charged.
  b.send({ t: "room", venueId: "champion" });
  assert.match((await b.next("error")).message, /Level 7 required/);
  b.send({ t: "join", code: room.code });
  const [ma, mb] = await Promise.all([a.next("match"), b.next("match")]);
  assert.equal(ma.private, true);
  assert.equal(mb.id, ma.id);
  a.send({ t: "resign" });
  await Promise.all([a.next("end"), b.next("end")]);
  // Private rooms never unlock venues.
  assert.deepEqual((await me(tb)).venueWins, {});
  a.ws.close();
  b.ws.close();
});

test("both players pay in, the winner takes both entries, and a rematch charges again", async () => {
  const [ta, tb] = [await guest(), await guest()];
  const [a, b] = [
    await connect(ta, { stakes: true }),
    await connect(tb, { stakes: true }),
  ];
  const [ma, mb] = await meet(a, b);
  for (const m of [ma, mb]) {
    assert.equal(m.entry, 250);
    assert.equal(m.pot, 500);
    assert.equal(m.coins, 750, "the phone is told the balance after paying");
  }
  assert.equal((await me(ta)).coins, 750);
  assert.equal((await me(tb)).coins, 750);
  a.send({ t: "resign" });
  const [lost, won] = await Promise.all([a.next("end"), b.next("end")]);
  assert.equal(lost.pot, 0);
  assert.equal(won.pot, 500);
  assert.equal(won.player.coins, 1250);
  assert.ok(won.crate.name, "an online win seals a crate");
  assert.equal(won.player.crates, 1);
  assert.equal(lost.crate, null);
  assert.equal((await me(ta)).coins, 750);
  assert.equal((await me(tb)).coins, 1250);
  assert.equal((await me(tb)).stats.coinsWon, 500);

  a.send({ t: "rematch" });
  await b.next("rematch");
  b.send({ t: "rematch" });
  await Promise.all([a.next("match"), b.next("match")]);
  assert.equal((await me(ta)).coins, 500);
  assert.equal((await me(tb)).coins, 1000);
  b.send({ t: "resign" });
  await Promise.all([a.next("end"), b.next("end")]);
  assert.equal((await me(ta)).coins, 1000);
  a.ws.close();
  b.ws.close();
});

test("a friend's room charges the city's entry; nobody pays when one phone cannot show it", async () => {
  const [ta, tb, tc] = [await guest(), await guest(), await guest()];
  const a = await connect(ta, { stakes: true }),
    b = await connect(tb, { stakes: true }),
    old = await connect(tc);
  a.send({ t: "room", venueId: "heritage" });
  b.send({ t: "join", code: (await a.next("room")).code });
  const [ma] = await Promise.all([a.next("match"), b.next("match")]);
  assert.equal(ma.private, true);
  assert.equal(ma.pot, 500);
  b.send({ t: "resign" });
  await Promise.all([a.next("end"), b.next("end")]);
  assert.equal((await me(ta)).coins, 1250);
  assert.equal((await me(tb)).coins, 750);

  a.send({ t: "leave" });
  a.send({ t: "room", venueId: "heritage" });
  old.send({ t: "join", code: (await a.next("room")).code });
  const [free] = await Promise.all([a.next("match"), old.next("match")]);
  assert.equal(free.pot, 0);
  old.send({ t: "resign" });
  await Promise.all([a.next("end"), old.next("end")]);
  assert.equal((await me(ta)).coins, 1250);
  assert.equal((await me(tc)).coins, 1000);
  for (const x of [a, b, old]) x.ws.close();
});

test("a match nobody finishes returns each entry once: both leave, or a deploy cuts in", async () => {
  const [ta, tb] = [await guest(), await guest()];
  const join = () =>
    Promise.all([ta, tb].map((t) => connect(t, { stakes: true })));
  const coins = async () => [(await me(ta)).coins, (await me(tb)).coins];
  let [a, b] = await join();
  await meet(a, b);
  assert.deepEqual(await coins(), [750, 750]);
  a.ws.close();
  b.ws.close();
  await new Promise((r) => setTimeout(r, 4000));
  assert.deepEqual(await coins(), [1000, 1000]);

  [a, b] = await join();
  await meet(a, b);
  assert.deepEqual(await coins(), [750, 750]);
  // What the new server does as it starts, while this one is still playing the match.
  const client = await new MongoClient(process.env.TEST_MONGODB_URI!).connect();
  await recoverInterruptedRacks(client.db(process.env.TEST_MONGODB_DB!));
  await client.close();
  assert.deepEqual(await coins(), [1000, 1000]);
  b.send({ t: "resign" });
  const end = await a.next("end");
  assert.equal(end.pot, 0);
  assert.equal(end.refunded, 250);
  assert.deepEqual(await coins(), [1000, 1000]);
  a.ws.close();
  b.ws.close();
});

test("a player short of the entry is turned away and nobody is charged", async () => {
  const mongo = await new MongoClient(process.env.TEST_MONGODB_URI!).connect();
  const players = mongo
    .db(process.env.TEST_MONGODB_DB!)
    .collection<any>("players");
  try {
    const [ta, tb] = [await guest(), await guest()];
    const [a, b] = [
      await connect(ta, { stakes: true }),
      await connect(tb, { stakes: true }),
    ];
    const idB = (await me(tb)).id;
    await players.updateOne({ _id: idB }, { $set: { coins: 249 } });
    b.send({ t: "queue", venueId: "heritage" });
    assert.equal(
      (await b.next("error")).message,
      "This table costs 250 coins.",
    );
    // The coins go while the player waits: whoever paid first gets theirs back.
    await players.updateOne({ _id: idB }, { $set: { coins: 250 } });
    b.send({ t: "room", venueId: "heritage" });
    const { code } = await b.next("room");
    await players.updateOne({ _id: idB }, { $set: { coins: 0 } });
    a.send({ t: "join", code });
    const [ea, eb] = await Promise.all([a.next("error"), b.next("error")]);
    assert.match(ea.message, /Nothing was charged/);
    assert.match(eb.message, /costs 250 coins/);
    assert.equal((await me(ta)).coins, 1000);
    assert.equal((await me(tb)).coins, 0);
    a.ws.close();
    b.ws.close();
  } finally {
    await mongo.close();
  }
});

test("a player hears when the opponent's link turns slow, recovers or goes quiet", async () => {
  const [a, b] = [await connect(await guest()), await connect(await guest())];
  await meet(a, b);
  a.send({ t: "ping", rtt: 2500 });
  await a.next("pong");
  assert.equal((await b.next("net")).opponent, "slow");
  a.send({ t: "ping", rtt: 2600 });
  a.send({ t: "ping", rtt: 90 });
  // Only changes are told: no second "slow", then "ok".
  assert.equal((await b.next("net")).opponent, "ok");
  // No ping for NET_QUIET_MS (1 s in this suite): the link has gone quiet.
  assert.equal((await b.next("net", 3000)).opponent, "slow");
  b.send({ t: "resign" });
  await Promise.all([a.next("end"), b.next("end")]);
  a.ws.close();
  b.ws.close();
});

test("the socket refuses strangers and junk", async () => {
  const ws = new WebSocket(base.replace(/^http/, "ws") + "/live");
  const first = new Promise<any>((resolve) => {
    ws.onmessage = (e) => resolve(JSON.parse(String(e.data)));
  });
  await new Promise((resolve) => (ws.onopen = resolve));
  ws.send(JSON.stringify({ t: "hello", token: "not-a-real-session-token" }));
  assert.equal((await first).t, "error");
  ws.close();
});
