import { installAdminAuth, passwordHash } from "./adminAuth";
import { revokeAppleToken } from "./appleTokens";
import { randomUUID, randomBytes } from "node:crypto";
import { z } from "zod";
import { drillTargets, venues } from "./catalog";
import type { Express, RequestHandler } from "express";
import type { Db } from "mongodb";
import { rateLimit } from "express-rate-limit";

export const eventInput = z
  .object({
    name: z.string().trim().min(3).max(70),
    subtitle: z.string().trim().min(3).max(100),
    description: z.string().trim().min(10).max(2000),
    level: z.number().int().min(1).max(100),
    currency: z.literal("coins").default("coins"),
    reward: z.number().int().min(0).max(10000),
    entry: z.literal(0).default(0),
    maxPlayers: z.number().int().min(2).max(1000).default(64),
    // Any drill the referee can replay; the city packs make weekly rotation free.
    drill: z
      .string()
      .refine((d) => d in drillTargets, "Unknown drill")
      .default("pocket"),
    placements: z
      .array(
        z
          .object({
            position: z.number().int().min(1).max(1000),
            amount: z.number().int().min(0).max(1000000).default(0),
            rubies: z.number().int().min(0).max(10000).default(0),
          })
          .strict(),
      )
      .max(100)
      .default([]),
    countries: z
      .array(z.string().regex(/^[A-Z]{2}$/))
      .max(250)
      .default([]),
    prize: z.string().trim().min(3).max(160),
    rules: z.array(z.string().trim().min(3).max(500)).min(2).max(20),
    startsAt: z.iso.datetime(),
    endsAt: z.iso.datetime(),
  })
  .strict()
  .refine(
    (v) => Date.parse(v.endsAt) > Date.parse(v.startsAt),
    "End must follow start",
  )
  .refine(
    (v) =>
      new Set(v.placements.map((p) => p.position)).size === v.placements.length,
    "Each rewarded position must be unique",
  )
  .refine(
    (v) => new Set(v.countries).size === v.countries.length,
    "Countries must be unique",
  )
  .refine(
    (v) =>
      v.placements.every(
        (p) => p.position <= v.maxPlayers && (p.amount > 0 || p.rubies > 0),
      ),
    "Each place needs an award and must fit the player limit",
  );
export function publicEvent(e: any) {
  const { _id, history, createdBy, updatedBy, participants, ...publicFields } =
    e;
  return { ...publicFields, registered: participants?.length ?? 0 };
}
export function eventIsOpen(e: any, now = Date.now()) {
  return (
    !!e &&
    e.status === "open" &&
    // An administrator can lock an open event to freeze entries and submissions without
    // closing it, which would settle prizes.
    !e.locked &&
    !e.entry &&
    e.currency === "coins" &&
    !e.countries?.length &&
    (!e.startsAt || Date.parse(e.startsAt) <= now) &&
    (!e.endsAt || Date.parse(e.endsAt) > now)
  );
}
/** Prize coins owed per finishing position, once an event closes. */
export function placementFor(event: any, position: number) {
  const row = (event.placements || []).find(
    (p: any) => p.position === position,
  );
  return row ? Math.floor(row.amount) : 0;
}
/**
 * Remove a player and everything keyed to them. Shared by self-service deletion and the admin
 * console so the two can never drift. Financial records are unlinked, not destroyed.
 */
export async function deletePlayer(db: Db, id: string) {
  await db.collection("players").deleteOne({ _id: id as any });
  await Promise.all([
    db.collection("sessions").deleteMany({ playerId: id }),
    db.collection("practiceTickets").deleteMany({ playerId: id }),
    db.collection("walletChallenges").deleteMany({ playerId: id }),
    db.collection("entries").deleteMany({ playerId: id }),
    db
      .collection<any>("tournaments")
      .updateMany({ participants: id }, { $pull: { participants: id } as any }),
    db.collection("leagueEntries").deleteMany({ playerId: id }),
    db
      .collection("reports")
      .deleteMany({ $or: [{ playerId: id }, { reporterId: id }] }),
    db
      .collection("payouts")
      .updateMany(
        { playerId: id },
        { $set: { playerId: null, playerDeletedAt: new Date() } },
      ),
    db
      .collection("players")
      .updateMany({}, { $pull: { blockedPlayers: id } as any }),
  ]);
}
export function installPlatform(
  app: Express,
  db: Db,
  required: RequestHandler,
  /** Tables, queues and connections, held in the match server's memory. */
  liveStats: () => unknown,
) {
  const users = db.collection<{
      _id: string;
      adminHistory: Record<string, unknown>[];
      [key: string]: any;
    }>("players"),
    events = db.collection<{
      _id: string;
      history: Record<string, unknown>[];
      [key: string]: any;
    }>("tournaments"),
    reports = db.collection<any>("reports"),
    entries = db.collection<any>("entries"),
    audit = db.collection<any>("adminAudit");
  const staffRequired = installAdminAuth(app, db);
  const admin: RequestHandler = (req: any, res, next) => {
    if (
      !["owner", "admin"].includes(req.player.role) ||
      !req.staff ||
      req.staff.mustChangePassword
    )
      return res.status(403).json({ error: "Administrator access required." });
    if (
      !req.session?.issuedAt ||
      Date.now() - new Date(req.session.issuedAt).getTime() > 15 * 60_000
    )
      return res
        .status(401)
        .json({ error: "Sign in again to administer CueMaster." });
    next();
  };
  const owner: RequestHandler = (req: any, res, next) =>
    req.player.role === "owner"
      ? next()
      : res.status(403).json({ error: "Owner access required." });
  app.get("/leaderboard", required, async (req: any, res) => {
    const scope = z
      .enum(["global", "country"])
      .default("global")
      .parse(req.query.scope);
    // Trophies rank online play; XP ranks everything a player has had verified.
    const metric = z
      .enum(["xp", "trophies"])
      .default("xp")
      .parse(req.query.metric);
    const blocked = req.player.blockedPlayers || [];
    const country = scope === "country" ? req.player.country : null;
    if (scope === "country" && !country)
      return res.json({
        scope,
        players: [],
        message: "Set your country in your profile first.",
      });
    const board = await users
      .find(
        {
          suspended: { $ne: true },
          _id: { $nin: blocked },
          ...(country ? { country } : {}),
        },
        {
          projection: {
            name: 1,
            avatar: 1,
            country: 1,
            xp: 1,
            trophies: 1,
            "stats.finishes": 1,
            "stats.cpuStreak": 1,
            "stats.bestStreak": 1,
            "stats.onlineWins": 1,
          },
        },
      )
      .sort(
        metric === "trophies"
          ? { trophies: -1, xp: -1, _id: 1 }
          : { xp: -1, "stats.finishes": -1, _id: 1 },
      )
      .limit(100)
      .toArray();
    const row = (u: any, rank: number) => ({
      id: u._id,
      rank,
      name: u.name,
      avatar: u.avatar,
      country: u.country,
      xp: u.xp,
      trophies: u.trophies || 0,
      onlineWins: u.stats?.onlineWins || 0,
      finishes: u.stats?.finishes || 0,
      streak: Math.max(0, u.stats?.cpuStreak || 0),
      bestStreak: u.stats?.bestStreak || 0,
    });
    // The player's own place, so someone outside the top 100 still sees where they stand.
    // Ties share the better rank.
    const field = metric === "trophies" ? "trophies" : "xp";
    const above = await users.countDocuments({
      suspended: { $ne: true },
      ...(country ? { country } : {}),
      [field]: { $gt: req.player[field] || 0 },
    });
    res.json({
      scope,
      metric:
        metric === "trophies"
          ? "Trophies are won and lost in online matches."
          : "XP comes from every verified rack and challenge.",
      players: board.map((u, i) => row(u, i + 1)),
      me: row(req.player, above + 1),
    });
  });
  app.post(
    "/players/:id/report",
    required,
    rateLimit({
      message: { error: "Too many requests. Please try again shortly." },
      windowMs: 3600000,
      limit: 10,
    }),
    async (req: any, res) => {
      const input = z
        .object({
          reason: z.enum(["name", "abuse", "cheating"]),
          details: z.string().trim().max(1000).default(""),
        })
        .strict()
        .parse(req.body);
      if (
        req.params.id === req.player._id ||
        !(await users.findOne({ _id: req.params.id }))
      )
        return res.status(404).json({ error: "Player not found." });
      await reports.insertOne({
        _id: randomUUID(),
        reporterId: req.player._id,
        playerId: req.params.id,
        ...input,
        status: "open",
        createdAt: new Date(),
      });
      res.status(201).json({ received: true });
    },
  );
  app.post(
    "/players/:id/block",
    required,
    rateLimit({
      message: { error: "Too many requests. Please try again shortly." },
      windowMs: 3600000,
      limit: 60,
    }),
    async (req: any, res) => {
      if (
        req.params.id === req.player._id ||
        !(await users.findOne({ _id: req.params.id }))
      )
        return res.status(404).json({ error: "Player not found." });
      if ((req.player.blockedPlayers || []).length >= 500)
        return res.status(409).json({
          error: "Block list is full. Unblock someone before adding another.",
        });
      await users.updateOne(
        { _id: req.player._id },
        { $addToSet: { blockedPlayers: req.params.id } },
      );
      res.json({ blocked: true });
    },
  );
  app.get("/me/blocked", required, async (req: any, res) => {
    const rows = await users
      .find(
        { _id: { $in: req.player.blockedPlayers || [] } },
        { projection: { name: 1 } },
      )
      .limit(200)
      .toArray();
    res.json({ players: rows.map((u) => ({ id: u._id, name: u.name })) });
  });
  app.delete("/players/:id/block", required, async (req: any, res) => {
    await users.updateOne(
      { _id: req.player._id },
      { $pull: { blockedPlayers: req.params.id } as any },
    );
    res.status(204).end();
  });
  // The house players are the club's own regulars, not people.
  const people = { house: { $ne: true } };
  const records = db.collection<any>("liveMatches");
  void records.createIndex({ endedAt: -1 }).catch(() => {});
  app.get("/admin/activity", staffRequired, admin, async (_req, res) => {
    const day = new Date(Date.now() - 86_400_000),
      week = new Date(Date.now() - 7 * 86_400_000);
    // ponytail: the four counts scan the players collection; index createdAt and lastSeenAt
    // once it holds about 100k players.
    const [total, newToday, activeToday, activeWeek, ended] = await Promise.all(
      [
        users.countDocuments(people),
        users.countDocuments({ ...people, createdAt: { $gte: day } }),
        users.countDocuments({ ...people, lastSeenAt: { $gte: day } }),
        users.countDocuments({ ...people, lastSeenAt: { $gte: week } }),
        records
          .find({ status: "ended" }, { projection: { actions: 0 } })
          .sort({ endedAt: -1 })
          .limit(20)
          .toArray(),
      ],
    );
    const found = new Map(
      (
        await users
          .find(
            { _id: { $in: ended.flatMap((m) => m.players) } },
            { projection: { name: 1, house: 1 } },
          )
          .toArray()
      ).map((u) => [u._id, u]),
    );
    res.json({
      players: { total, newToday, activeToday, activeWeek },
      live: liveStats(),
      recent: ended.map((m) => ({
        venue: venues.find((v) => v.id === m.venueId)?.name ?? m.venueId,
        private: !!m.private,
        reason: m.reason,
        endedAt: m.endedAt,
        winner: m.winner,
        players: m.players.map((id: string) => ({
          id,
          name: found.get(id)?.name ?? "Deleted player",
          house: !!found.get(id)?.house,
        })),
      })),
    });
  });
  app.get("/admin/overview", staffRequired, admin, async (_req, res) =>
    res.json({
      players: await users.countDocuments(people),
      tournaments: await events.countDocuments(),
      openReports: await reports.countDocuments({ status: "open" }),
    }),
  );
  app.get("/admin/tournaments", staffRequired, admin, async (_req, res) =>
    res.json(
      (
        await events
          .find({ currency: "coins", entry: { $in: [0, null] } })
          .sort({ createdAt: -1 })
          .limit(100)
          .toArray()
      ).map(publicEvent),
    ),
  );
  app.post(
    "/admin/tournaments",
    staffRequired,
    admin,
    async (req: any, res) => {
      const data = eventInput.parse(req.body),
        id = randomUUID(),
        at = new Date();
      const event = {
        ...data,
        id,
        kind: "coins",
        status: "draft",
        targets: drillTargets[data.drill],
        version: 1,
        createdAt: at,
        createdBy: req.player._id,
        history: [{ action: "created", actor: req.player._id, at }],
      };
      await events.insertOne({ _id: id, ...event });
      res.status(201).json(publicEvent(event));
    },
  );
  app.patch(
    "/admin/tournaments/:id",
    staffRequired,
    admin,
    async (req: any, res) => {
      const { version, ...data } = z
        .object({ version: z.number().int().positive(), data: eventInput })
        .strict()
        .parse(req.body);
      const updated = await events.findOneAndUpdate(
        { id: req.params.id, status: { $in: ["draft", "announced"] }, version },
        {
          $set: {
            ...data.data,
            targets: drillTargets[data.data.drill],
            kind: "coins",
            updatedBy: req.player._id,
          },
          $inc: { version: 1 },
          $push: {
            history: {
              action: "edited",
              actor: req.player._id,
              at: new Date(),
            },
          } as any,
        },
        { returnDocument: "after" },
      );
      if (!updated)
        return res.status(409).json({
          error:
            "Only drafts and announced events can be edited. Refresh before retrying.",
        });
      res.json(publicEvent(updated));
    },
  );
  app.post(
    "/admin/tournaments/:id/status",
    staffRequired,
    admin,
    async (req: any, res) => {
      const { status, version } = z
        .object({
          status: z.enum(["announced", "open", "closed"]),
          version: z.number().int().positive(),
        })
        .strict()
        .parse(req.body);
      const event = await events.findOne({ id: req.params.id, version });
      if (!event)
        return res
          .status(409)
          .json({ error: "Event changed. Refresh before retrying." });
      if (
        event.status === "closed" ||
        (event.status === "open" && status !== "closed")
      )
        return res.status(409).json({
          error:
            "Published competitions can only be closed. Create a new event for new rules.",
        });
      if (
        status === "open" &&
        (event.currency !== "coins" ||
          event.entry ||
          event.countries?.length ||
          !(event.drill in drillTargets))
      )
        return res.status(409).json({
          error:
            "Only free competitions with supported drills and open eligibility can be published.",
        });
      if (
        status === "open" &&
        (!event.endsAt || Date.parse(event.endsAt) <= Date.now())
      )
        return res
          .status(409)
          .json({ error: "Choose a future closing date before publishing." });
      const updated = await events.findOneAndUpdate(
        { id: event.id, version },
        {
          $set: { status },
          $inc: { version: 1 },
          $push: {
            history: { action: status, actor: req.player._id, at: new Date() },
          } as any,
        },
        { returnDocument: "after" },
      );
      if (!updated)
        return res
          .status(409)
          .json({ error: "Event changed. Refresh before retrying." });
      const settlement =
        status === "closed" ? await settle(updated, req.staff._id) : null;
      res.json({ ...publicEvent(updated), settlement });
    },
  );
  app.post(
    "/admin/tournaments/:id/lock",
    staffRequired,
    admin,
    async (req: any, res) => {
      const { locked, version, reason } = z
        .object({
          locked: z.boolean(),
          version: z.number().int().positive(),
          reason: z.string().trim().min(5).max(300),
        })
        .strict()
        .parse(req.body);
      const updated = await events.findOneAndUpdate(
        { id: req.params.id, status: "open", version },
        {
          $set: { locked, updatedBy: req.player._id },
          $inc: { version: 1 },
          $push: {
            history: {
              action: locked ? "locked" : "unlocked",
              actor: req.player._id,
              reason,
              at: new Date(),
            },
          } as any,
        },
        { returnDocument: "after" },
      );
      if (!updated)
        return res.status(409).json({
          error:
            "Only current open events can be locked. Refresh before retrying.",
        });
      res.json(publicEvent(updated));
    },
  );
  /**
   * Pay a closed coin competition. Ranking matches the public board: fewest shots first, then
   * whoever got there earliest. Each credit is guarded by its own `prize:<event>` marker, so
   * running this twice — or resuming after a crash — pays every winner exactly once.
   */
  async function settle(event: any, actor: string) {
    if (
      event.entry ||
      event.currency !== "coins" ||
      !(event.placements || []).length
    )
      return { paid: [], skipped: "No coin placements to pay." };
    // Suspended players are hidden from the public board, so they must not be paid from it
    // either: banning a cheater before settlement has to actually cost them the prize.
    const ranked = await entries
      .aggregate([
        { $match: { eventId: event.id, score: { $exists: true } } },
        { $sort: { score: 1, submittedAt: 1, playerId: 1 } },
        {
          $lookup: {
            from: "players",
            localField: "playerId",
            foreignField: "_id",
            as: "player",
          },
        },
        { $unwind: "$player" },
        { $match: { "player.suspended": { $ne: true } } },
        { $limit: 1000 },
        { $project: { playerId: 1 } },
      ])
      .toArray();
    const paid: {
      playerId: string;
      position: number;
      coins: number;
      rubies: number;
    }[] = [];
    for (const [index, entry] of ranked.entries()) {
      const coins = placementFor(event, index + 1);
      const rubies =
        event.placements.find((p: any) => p.position === index + 1)?.rubies ??
        0;
      if (!coins && !rubies) continue;
      const key = `prize:${event.id}`;
      const credited = await users.findOneAndUpdate(
        { _id: entry.playerId, completed: { $ne: key } },
        {
          $addToSet: { completed: key },
          $inc: { coins, rubies, "stats.coinsWon": coins },
        },
      );
      if (credited)
        paid.push({
          playerId: entry.playerId,
          position: index + 1,
          coins,
          rubies,
        });
    }
    await audit.insertOne({
      _id: randomUUID(),
      action: "tournament.settled",
      actor,
      at: new Date(),
      event: { id: event.id, name: event.name },
      reason: `Paid ${paid.length} placement${paid.length === 1 ? "" : "s"}`,
      paid,
    });
    return { paid };
  }
  app.post(
    "/admin/tournaments/:id/settle",
    staffRequired,
    admin,
    async (req: any, res) => {
      const event = await events.findOne({ id: req.params.id });
      if (!event) return res.status(404).json({ error: "Event not found." });
      if (event.status !== "closed")
        return res
          .status(409)
          .json({ error: "Close the event before paying prizes." });
      res.json(await settle(event, req.staff._id));
    },
  );
  app.delete(
    "/admin/tournaments/:id",
    staffRequired,
    admin,
    async (req: any, res) => {
      const { version, reason } = z
        .object({
          version: z.number().int().positive(),
          reason: z.string().trim().min(5).max(300),
        })
        .strict()
        .parse(req.body);
      const event = await events.findOne({ id: req.params.id, version });
      if (!event)
        return res
          .status(409)
          .json({ error: "Event changed. Refresh before retrying." });
      // An open competition holds live entries; close it first so players see a result.
      if (event.status === "open")
        return res
          .status(409)
          .json({ error: "Close the competition before deleting it." });
      if (await entries.countDocuments({ eventId: event.id }, { limit: 1 }))
        return res.status(409).json({
          error:
            "Players have entered this event. Their records must be kept; close it instead.",
        });
      // Written before the delete: the audit must survive even if the removal fails.
      await audit.insertOne({
        _id: randomUUID(),
        action: "tournament.deleted",
        actor: req.staff._id,
        actorName: req.staff.username,
        reason,
        at: new Date(),
        event: publicEvent(event),
      });
      const removed = await events.deleteOne({ id: event.id, version });
      if (!removed.deletedCount)
        return res
          .status(409)
          .json({ error: "Event changed. Refresh before retrying." });
      res.json({ deleted: true });
    },
  );
  app.get("/admin/audit", staffRequired, admin, async (_req, res) =>
    res.json(await audit.find({}).sort({ at: -1 }).limit(200).toArray()),
  );
  app.get("/admin/players", staffRequired, admin, async (req: any, res) => {
    const q = z.string().max(80).default("").parse(req.query.q);
    const safe = q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const rows = await users
      .find(
        q
          ? { $or: [{ _id: q }, { name: { $regex: safe, $options: "i" } }] }
          : {},
        {
          projection: {
            name: 1,
            role: 1,
            suspended: 1,
            banned: 1,
            xp: 1,
            coins: 1,
            createdAt: 1,
            lastSeenAt: 1,
            house: 1,
          },
        },
      )
      .sort({ createdAt: -1 })
      .limit(50)
      .toArray();
    res.json(rows.map(({ _id, ...p }) => ({ id: _id, ...p })));
  });
  app.patch(
    "/admin/players/:id",
    staffRequired,
    admin,
    async (req: any, res) => {
      const input = z
        .object({
          suspended: z.boolean().optional(),
          // A ban is a permanent suspension: it also sets `suspended`, and only an explicit
          // unban lifts it. Suspension alone is the reversible, time-boxed tool.
          banned: z.boolean().optional(),
          coins: z.number().int().min(0).max(1_000_000_000).optional(),
          xp: z.number().int().min(0).max(1_000_000_000).optional(),
          name: z
            .string()
            .trim()
            .min(2)
            .max(24)
            .regex(/^[\p{L}\p{N} _.'-]+$/u)
            .optional(),
          reason: z.string().trim().min(5).max(300),
        })
        .strict()
        .parse(req.body);
      const target = await users.findOne({ _id: req.params.id });
      if (!target) return res.status(404).json({ error: "Player not found." });
      if (
        target.role === "owner" ||
        (target.role === "admin" && req.player.role !== "owner")
      )
        return res
          .status(403)
          .json({ error: "Cannot modify this administrator." });
      const { reason, ...update } = input as Record<string, unknown>;
      if (input.banned !== undefined) update.suspended = input.banned;
      else if (input.suspended === false && target.banned)
        return res.status(409).json({
          error: "This account is banned. Unban it to restore access.",
        });
      const changed = await users.updateOne(
        { _id: target._id, role: target.role ?? { $exists: false } },
        {
          $set: update,
          $push: {
            adminHistory: {
              actor: req.player._id,
              at: new Date(),
              reason,
              changes: update,
            },
          } as any,
        },
      );
      if (!changed.matchedCount)
        return res
          .status(409)
          .json({ error: "Player changed. Refresh before retrying." });
      if (input.suspended || input.banned)
        await db.collection("sessions").deleteMany({ playerId: target._id });
      res.json({ updated: true });
    },
  );
  app.delete(
    "/admin/players/:id",
    staffRequired,
    admin,
    async (req: any, res) => {
      const { reason } = z
        .object({ reason: z.string().trim().min(5).max(300) })
        .strict()
        .parse(req.body);
      const target = await users.findOne({ _id: req.params.id });
      if (!target) return res.status(404).json({ error: "Player not found." });
      if (target.role === "owner" || target.role === "admin")
        return res
          .status(403)
          .json({ error: "Administrators are managed from the staff page." });
      let appleRevoked: boolean | null = null;
      if (target.providers?.apple) {
        try {
          await revokeAppleToken(
            target.appleCredential,
            target.providers.apple,
          );
          appleRevoked = true;
        } catch {
          appleRevoked = false;
        }
      }
      // Written before the delete so the record survives even if the removal fails.
      await audit.insertOne({
        _id: randomUUID(),
        action: "player.deleted",
        actor: req.staff._id,
        actorName: req.staff.username,
        reason,
        at: new Date(),
        player: {
          id: target._id,
          name: target.name,
          coins: target.coins,
          xp: target.xp,
        },
        appleRevoked,
      });
      await deletePlayer(db, target._id);
      res.json({ deleted: true, appleRevoked });
    },
  );
  app.get("/admin/staff", staffRequired, admin, owner, async (_req, res) =>
    res.json(
      await db
        .collection("administrators")
        .find({}, { projection: { passwordHash: 0 } })
        .limit(50)
        .toArray(),
    ),
  );
  app.post(
    "/admin/staff",
    staffRequired,
    admin,
    owner,
    async (req: any, res) => {
      const input = z
        .object({
          username: z
            .string()
            .trim()
            .toLowerCase()
            .regex(/^[a-z0-9._-]{3,60}$/),
          name: z.string().trim().min(2).max(80),
          email: z.email().max(254),
        })
        .strict()
        .parse(req.body);
      const temporaryPassword = randomBytes(24).toString("base64url"),
        id = randomUUID();
      await db.collection<any>("administrators").insertOne({
        _id: id,
        ...input,
        role: "admin",
        passwordHash: await passwordHash(temporaryPassword),
        mustChangePassword: true,
        emailVerified: false,
        createdAt: new Date(),
        history: [{ action: "created", actor: req.staff._id, at: new Date() }],
      });
      res.set("Cache-Control", "no-store").status(201).json({
        id,
        temporaryPassword,
        message:
          "Shown once. Deliver privately. Password change is required at first sign-in.",
      });
    },
  );
  app.patch(
    "/admin/staff/:id",
    staffRequired,
    admin,
    owner,
    async (req: any, res) => {
      const input = z
        .object({
          disabled: z.boolean(),
          reason: z.string().trim().min(5).max(300),
        })
        .strict()
        .parse(req.body);
      const changed = await db.collection<any>("administrators").updateOne(
        { _id: req.params.id, role: "admin" },
        {
          $set: { disabled: input.disabled },
          $push: {
            history: {
              action: input.disabled ? "disabled" : "enabled",
              actor: req.staff._id,
              reason: input.reason,
              at: new Date(),
            },
          } as any,
        },
      );
      if (!changed.matchedCount)
        return res.status(404).json({
          error: "Staff member not found or protected owner account.",
        });
      await db
        .collection("adminSessions")
        .deleteMany({ adminId: req.params.id });
      res.json({ updated: true });
    },
  );
  app.get("/admin/reports", staffRequired, admin, async (_req, res) =>
    res.json(
      await reports
        .find({ status: "open" })
        .sort({ createdAt: 1 })
        .limit(100)
        .toArray(),
    ),
  );
  app.post(
    "/admin/reports/:id/resolve",
    staffRequired,
    admin,
    async (req: any, res) => {
      const { note } = z
        .object({ note: z.string().trim().min(3).max(500) })
        .strict()
        .parse(req.body);
      const changed = await reports.updateOne(
        { _id: req.params.id, status: "open" },
        {
          $set: {
            status: "resolved",
            note,
            resolvedBy: req.player._id,
            resolvedAt: new Date(),
          },
        },
      );
      if (!changed.matchedCount)
        return res.status(409).json({ error: "Report is no longer open." });
      res.json({ resolved: true });
    },
  );
  app.get(
    "/admin/tournaments/:id/audit",
    staffRequired,
    admin,
    async (req: any, res) => {
      const event = await events.findOne({ id: req.params.id });
      if (!event) return res.status(404).json({ error: "Event not found." });
      res.json(event.history || []);
    },
  );
}
