// @env ADMIN_SETUP_KEY=qa-admin-activity-setup-key-0123456789 HOUSE_WAIT_MS=60000
import { test } from "node:test";
import assert from "node:assert/strict";
import { MongoClient } from "mongodb";
import { randomUUID } from "node:crypto";
import { passwordHash } from "../src/adminAuth";
import { guestToken, me, connect, meet } from "./liveClient";
const base = process.env.TEST_API_URL || "http://127.0.0.1:4000";

test(
  "the owner sets their own password; activity is staff-only and counts people, tables and matches",
  { skip: !process.env.TEST_MONGODB_DB },
  async () => {
    const dbName = process.env.TEST_MONGODB_DB!;
    assert.match(dbName, /_qa$/);
    const client = await new MongoClient(
        process.env.TEST_MONGODB_URI || "mongodb://127.0.0.1:27028",
      ).connect(),
      db = client.db(dbName),
      admins = db.collection<any>("administrators"),
      players = db.collection<any>("players");
    const call = async (
      path: string,
      token = "",
      method = "GET",
      body?: unknown,
    ) => {
      const r = await fetch(base + path, {
        method,
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      return {
        status: r.status,
        body: r.status === 204 ? null : await r.json(),
      };
    };
    const staffId = randomUUID(),
      oldId = randomUUID(),
      houseId = randomUUID(),
      sockets: WebSocket[] = [];
    try {
      // This database is disposable; an owner left by another suite would close setup.
      await admins.deleteMany({ role: "owner" });
      assert.deepEqual((await call("/admin/auth/setup")).body, {
        needed: true,
      });
      const password = randomUUID() + randomUUID();
      const setup = {
        setupKey: process.env.ADMIN_SETUP_KEY,
        username: "QA-Owner",
        name: "QA owner",
        password,
      };
      const wrongKey = { ...setup, setupKey: "a different key of some length" };
      assert.equal(
        (await call("/admin/auth/setup", "", "POST", wrongKey)).status,
        403,
      );
      assert.equal(
        (await call("/admin/auth/setup", "", "POST", setup)).status,
        201,
      );
      assert.deepEqual((await call("/admin/auth/setup")).body, {
        needed: false,
      });
      const again = { ...setup, username: "someone-else" };
      assert.equal(
        (await call("/admin/auth/setup", "", "POST", again)).status,
        409,
        "a second owner is refused",
      );
      const login = await call("/admin/auth/login", "", "POST", {
        username: "qa-owner",
        password,
      });
      assert.equal(login.status, 200);
      assert.equal(login.body.admin.role, "owner");
      assert.equal(login.body.admin.mustChangePassword, false);
      const owner = login.body.token;
      const before = (await call("/admin/activity", owner)).body;

      // Staff only: no session, a player's session, and staff who must still change a
      // temporary password are all turned away.
      const ta = await guestToken();
      assert.equal((await call("/admin/activity")).status, 401);
      assert.equal((await call("/admin/activity", ta)).status, 401);
      const staffPassword = randomUUID() + randomUUID();
      await admins.insertOne({
        _id: staffId,
        username: `qa-activity-${staffId}`,
        name: "QA staff",
        role: "admin",
        passwordHash: await passwordHash(staffPassword),
        mustChangePassword: true,
      });
      const staff = (
        await call("/admin/auth/login", "", "POST", {
          username: `qa-activity-${staffId}`,
          password: staffPassword,
        })
      ).body.token;
      assert.equal((await call("/admin/activity", staff)).status, 403);

      // Three new players (`ta` above), one of whom opens the app; one who last played three
      // days ago; and a house player, who never counts.
      const [tb, tc] = [await guestToken(), await guestToken()];
      const idA = (await me(ta)).id;
      const daysAgo = new Date(Date.now() - 3 * 86_400_000);
      await players.insertMany([
        { _id: oldId, name: "QA old", createdAt: daysAgo, lastSeenAt: daysAgo },
        {
          _id: houseId,
          name: "QA house",
          house: true,
          createdAt: new Date(),
          lastSeenAt: new Date(),
        },
      ]);
      let now = (await call("/admin/activity", owner)).body;
      assert.deepEqual(now.players, {
        total: before.players.total + 4,
        newToday: before.players.newToday + 3,
        activeToday: before.players.activeToday + 1,
        activeWeek: before.players.activeWeek + 2,
      });
      assert.equal(
        (await call("/admin/overview", owner)).body.players,
        now.players.total,
        "one player total on the page",
      );

      // Two players at a table and a third searching for one.
      const [a, b, c] = [
        await connect(ta),
        await connect(tb),
        await connect(tc),
      ];
      sockets.push(a.ws, b.ws, c.ws);
      const [ma] = await meet(a, b);
      const idB = ma.opponent.id;
      c.send({ t: "queue", venueId: "heritage" });
      await c.next("queued");
      now = (await call("/admin/activity", owner)).body;
      assert.equal(now.live.tables.length, before.live.tables.length + 1);
      assert.equal(now.live.searching, before.live.searching + 1);
      assert.ok(now.live.connected >= 3);
      const table = now.live.tables.at(-1);
      assert.equal(table.venue, "Lagos");
      assert.equal(table.private, false);
      assert.deepEqual(
        table.players.map((p: any) => p.id).sort(),
        [idA, idB].sort(),
      );

      // A resign ends it: off the live list at once, first in the finished matches.
      a.send({ t: "resign" });
      await Promise.all([a.next("end"), b.next("end")]);
      now = (await call("/admin/activity", owner)).body;
      assert.equal(
        now.live.tables.length,
        before.live.tables.length,
        "a finished table waiting for a rematch is not in play",
      );
      assert.ok(now.recent.length <= 20);
      const [last] = now.recent;
      assert.equal(last.winner, idB);
      assert.equal(last.reason, "resign");
      assert.equal(last.venue, "Lagos");
      assert.deepEqual(
        last.players.map((p: any) => p.id).sort(),
        [idA, idB].sort(),
      );
      assert.ok(
        last.players.every((p: any) => p.name === "Rookie" && !p.house),
      );
      assert.equal(last.actions, undefined, "shot logs stay on the server");
    } finally {
      for (const ws of sockets) ws.close();
      await admins.deleteMany({ _id: { $in: ["owner", staffId] } });
      await db
        .collection("adminSessions")
        .deleteMany({ adminId: { $in: ["owner", staffId] } });
      await players.deleteMany({ _id: { $in: [oldId, houseId] } });
      await client.close();
    }
  },
);
