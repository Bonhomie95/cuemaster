import { assertProductionConfig, listenHost } from "./config";
import { installLegal, legalConfigured } from "./legal";
import { installRewards, crateAwardStage, publicCrate } from "./rewards";
import { installDaily, track, addPassXp, DAILY } from "./daily";
import { installStore, billingConfigured, piggyDeposit } from "./store";
import { installLeagues, recordLeague } from "./leagues";
import { installAds, adsConfigured, clientRedeemAllowed } from "./ads";
import { installLive } from "./live";
import { installLinks } from "./links";
import { installInvites, settleInvite } from "./invites";
import {
  appleConfigured,
  exchangeAppleCode,
  revokeAppleToken,
} from "./appleTokens";
import { fileURLToPath } from "node:url";
import {
  installPlatform,
  publicEvent,
  eventIsOpen,
  deletePlayer,
} from "./platform";
import { makeCpu } from "../../mobile/src/game/cpu";
import { cues, cueById } from "../../mobile/src/game/cues";
import "dotenv/config";
import express from "express";
import cors from "cors";
import helmet from "helmet";
import { rateLimit } from "express-rate-limit";
import { MongoClient } from "mongodb";
import { randomBytes, randomUUID, createHash } from "node:crypto";
import { Worker } from "node:worker_threads";
import { z } from "zod";
import {
  venues,
  challenges,
  cityChallenges,
  drillTargets,
  tournaments,
  levelOf,
  venueLock,
  dailyKey,
  REPLAY_XP,
  DAILY_REPLAY_XP_LIMIT,
  DAILY_SHOT_XP,
  EVENT_XP,
} from "./catalog";
import { replayMatch } from "../../mobile/src/game/session";
import { verifyIdentity } from "./auth";
assertProductionConfig(process.env);
if (process.env.NODE_ENV === "production" && clientRedeemAllowed())
  console.warn(
    "ADS_CLIENT_REDEEM=1: rewarded videos pay on the app's word. Remove it once real AdMob units with the server callback ship.",
  );
const port = Number(process.env.PORT || 4000);
const client = new MongoClient(
  process.env.MONGODB_URI || "mongodb://127.0.0.1:27028",
);
await client.connect();
const db = client.db(process.env.MONGODB_DB || "cuemaster");
const users = db.collection<any>("players"),
  sessions = db.collection<any>("sessions"),
  tickets = db.collection<any>("practiceTickets"),
  entries = db.collection<any>("entries"),
  nonces = db.collection<any>("nonces");
await Promise.all([
  db
    .collection("walletChallenges")
    .createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
  sessions.createIndex({ tokenHash: 1 }, { unique: true }),
  db
    .collection("administrators")
    .createIndex({ username: 1 }, { unique: true }),
  db
    .collection("adminSessions")
    .createIndex({ tokenHash: 1 }, { unique: true }),
  db
    .collection("adminSessions")
    .createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
  sessions.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
  // The leaderboard sorts every unsuspended player by XP; without this it is a collection
  // scan that fails outright once the in-memory sort passes 32MB.
  users.createIndex({ xp: -1, "stats.finishes": -1, _id: 1 }),
  users.createIndex({ trophies: -1, xp: -1, _id: 1 }),
  // The country boards: without these a small country walks the whole global index.
  users.createIndex({ country: 1, xp: -1, "stats.finishes": -1, _id: 1 }),
  users.createIndex({ country: 1, trophies: -1, xp: -1, _id: 1 }),
  // Every house seating reads the house players; partial, so the index holds only those 40.
  users.createIndex({ house: 1 }, { partialFilterExpression: { house: true } }),
  users.createIndex({ "providers.google": 1 }, { unique: true, sparse: true }),
  users.createIndex({ "providers.apple": 1 }, { unique: true, sparse: true }),
  entries.createIndex({ playerId: 1, eventId: 1 }, { unique: true }),
  entries.createIndex({ eventId: 1, score: 1, submittedAt: 1 }),
  db.collection("purchases").createIndex({ playerId: 1, createdAt: -1 }),
  db
    .collection("adTickets")
    .createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
  tickets.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
  nonces.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
]);
const events = db.collection<any>("tournaments");
await events.createIndex({ id: 1 }, { unique: true });
// One round trip: every one counts on a cold start, which a player is waiting through.
await events.bulkWrite(
  tournaments.map((event) => ({
    updateOne: {
      filter: { id: event.id },
      update: {
        $setOnInsert: {
          ...event,
          version: 1,
          drill: "pocket",
          targets: [1],
          createdAt: new Date(),
          history: [],
        },
      },
      upsert: true,
    },
  })),
);
const app = express();
app.disable("x-powered-by");
if (process.env.TRUST_PROXY)
  app.set(
    "trust proxy",
    process.env.TRUST_PROXY.split(",").map((s) => s.trim()),
  );
app.use(helmet());
app.use((_req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});
app.use(
  "/admin",
  express.static(fileURLToPath(new URL("../public/admin", import.meta.url)), {
    index: "index.html",
    dotfiles: "deny",
  }),
);
installLegal(app);
installLinks(app);
const origins = (
  process.env.CORS_ORIGINS || "http://localhost:8081,http://127.0.0.1:8081"
)
  .split(",")
  .map((s) => s.trim());
app.use(
  cors({
    origin: (origin, cb) => cb(null, !origin || origins.includes(origin)),
  }),
);
app.use(express.json({ limit: "48kb" }));
app.use(
  rateLimit({
    message: { error: "Too many requests. Please try again shortly." },
    windowMs: 60_000,
    limit: 120,
    standardHeaders: "draft-8",
    legacyHeaders: false,
  }),
);
const authLimit = rateLimit({
  message: { error: "Too many requests. Please try again shortly." },
  windowMs: 60_000,
  limit: 15,
});
const hash = (v: string) => createHash("sha256").update(v).digest("hex");
// Store forms and the in-app links need absolute URLs; PUBLIC_BASE_URL is the deployed origin.
const publicUrl = (path: string) =>
  (process.env.PUBLIC_BASE_URL || `http://127.0.0.1:${port}`).replace(
    /\/$/,
    "",
  ) + path;
const publicUser = (u: any) => ({
  id: u._id,
  name: u.name,
  country: u.country,
  avatar: u.avatar,
  guest: Object.keys(u.providers || {}).length === 0,
  providers: Object.keys(u.providers || {}),
  xp: u.xp,
  level: levelOf(u.xp),
  coins: u.coins,
  rubies: u.rubies || 0,
  // Anyone who has bought something never sees an interstitial.
  paying: (u.purchaseKeys || []).length > 0,
  trophies: u.trophies || 0,
  crates: (u.crates || []).length,
  ownedCues: u.ownedCues || ["club"],
  selectedCue: u.selectedCue || "club",
  completed: u.completed || [],
  selectedTable: u.selectedTable,
  venueWins: u.venueWins || {},
  // Every table is on show; this says what each locked one still asks for.
  locks: Object.fromEntries(
    venues.flatMap((v) => {
      const lock = venueLock(u, v);
      return lock ? [[v.id, lock]] : [];
    }),
  ),
  stats: u.stats || { finishes: 0, shots: 0 },
  starterBought: !!u.starterBought,
  passPremiumSeason: u.passPremiumSeason ?? null,
  createdAt: u.createdAt,
});
async function issue(playerId: string) {
  const token = randomBytes(32).toString("base64url");
  await sessions.insertOne({
    _id: randomUUID(),
    playerId,
    tokenHash: hash(token),
    issuedAt: new Date(),
    expiresAt: new Date(Date.now() + 30 * 86400000),
  });
  return token;
}
async function playerForToken(token: string, req: any = {}) {
  const s = await sessions.findOne({
    tokenHash: hash(token),
    expiresAt: { $gt: new Date() },
  });
  req.session = s;
  return s ? await users.findOne({ _id: s.playerId }) : null;
}
async function account(req: any) {
  const token = req.headers.authorization?.match(/^Bearer (.+)$/)?.[1];
  return token ? playerForToken(token, req) : null;
}
const suspendedMessage = (u: any) =>
  u.banned
    ? "This account has been banned."
    : "This account is suspended. Contact support.";
async function required(req: any, res: any, next: any) {
  const u = await account(req);
  if (!u) return res.status(401).json({ error: "Please sign in again." });
  if (u.suspended) return res.status(403).json({ error: suspendedMessage(u) });
  // "Active today / this week" on the admin page: one write per player per ten minutes at most.
  if (!(u.lastSeenAt > Date.now() - 10 * 60_000))
    await users
      .updateOne({ _id: u._id }, { $set: { lastSeenAt: new Date() } })
      .catch(() => {});
  req.player = u;
  next();
}
app.get("/health", async (_req, res) => {
  await db.command({ ping: 1 });
  res.json({ ok: true, database: "mongodb" });
});
app.get("/config", (_req, res) =>
  res.json({
    google: !!process.env.GOOGLE_CLIENT_IDS,
    googleWebClientId: process.env.GOOGLE_WEB_CLIENT_ID || "",
    apple: appleConfigured(),
    cashPayouts: false,
    onlineMatchmaking: true,
    legal: legalConfigured(),
    rubyStore: billingConfigured(),
    // Per platform, so a phone whose store is not switched on hides its paid offers.
    billing: {
      ios: billingConfigured("ios"),
      android: billingConfigured("android"),
    },
    ads: adsConfigured(),
    // Interstitial units, per platform: empty (the default) keeps interstitials off, so they
    // switch on and off here without a new app build.
    interstitial: {
      ios: process.env.ADMOB_IOS_INTERSTITIAL || "",
      android: process.env.ADMOB_ANDROID_INTERSTITIAL || "",
    },
    // The oldest app build still served (iPhone build number, Android version code); an older app
    // shows only an Update button. 0, the default, turns it off. Apps read this from Android 16
    // and iPhone build 23 on; builds before those never see it.
    minBuild: {
      ios: Number(process.env.MIN_IOS_BUILD) || 0,
      android: Number(process.env.MIN_ANDROID_VERSION_CODE) || 0,
    },
    urls: {
      privacy: publicUrl("/legal/privacy"),
      terms: publicUrl("/legal/terms"),
      support: publicUrl("/legal/support"),
      deleteAccount: publicUrl("/legal/delete-account"),
      odds: publicUrl("/legal/odds"),
    },
  }),
);
/**
 * The catalog is the same for every player and the first call of every app start, so it is built
 * at most once a minute, and afresh as soon as an administrator's change to an event has landed.
 */
let catalog: { at: number; body: Promise<string> } | null = null;
app.use("/admin/tournaments", (req, res, next) => {
  if (req.method !== "GET") res.on("finish", () => (catalog = null));
  next();
});
app.get("/catalog", async (_req, res) => {
  if (!catalog || Date.now() - catalog.at > 60_000) {
    const body = (async () =>
      JSON.stringify({
        venues,
        challenges,
        cityChallenges,
        // Players see events that run: an announcement is a "coming soon" card store review
        // reads as placeholder content, and a USDC event advertises a real-money prize that does
        // not exist. Both stay in the admin console and appear once opened.
        tournaments: (
          await events
            .find({
              status: { $nin: ["draft", "announced"] },
              kind: { $ne: "crypto" },
            })
            .limit(100)
            .toArray()
        ).map(publicEvent),
        cues,
      }))();
    catalog = { at: Date.now(), body };
    body.catch(() => (catalog = null));
  }
  res.type("json").send(await catalog.body);
});
app.post("/me/cue", required, async (req: any, res) => {
  const { cueId } = z
    .object({ cueId: z.enum(["club", "precision", "master"]) })
    .parse(req.body);
  const cue = cueById(cueId);
  if (cue.id === "club" || (req.player.ownedCues || []).includes(cue.id)) {
    const u = await users.findOneAndUpdate(
      { _id: req.player._id },
      { $set: { selectedCue: cue.id } },
      { returnDocument: "after" },
    );
    return res.json(publicUser(u));
  }
  const u = await users.findOneAndUpdate(
    {
      _id: req.player._id,
      coins: { $gte: cue.price },
      ownedCues: { $ne: cue.id },
    },
    {
      $inc: { coins: -cue.price },
      $addToSet: { ownedCues: cue.id },
      $set: { selectedCue: cue.id },
    },
    { returnDocument: "after" },
  );
  if (u) return res.json(publicUser(u));
  const current = await users.findOne({ _id: req.player._id });
  if (!current) return res.status(401).json({ error: "Please sign in again." });
  if ((current.ownedCues || []).includes(cue.id))
    return res.json(publicUser(current));
  return res.status(409).json({ error: "Not enough coins for this cue." });
});
const shotInput = z.object({
  angle: z.number().finite().min(-1000).max(1000),
  power: z.number().min(0.001).max(1),
  side: z.number().min(-1).max(1),
  top: z.number().min(-1).max(1),
});
const shot = shotInput.strict();
const CPU_WIN_XP = 30;
/**
 * The newest way the computer takes ball in hand (`Session.botPlacement`). A rack keeps the
 * one it started with: apps that send none (Android 16, iPhone 23 and older) get 0, the one
 * they play, so their wins still replay the same here.
 */
const BOT_PLACEMENT = 1;
// Embedded match state makes charging and retry protection a single atomic write.
app.post("/local-matches/start", required, async (req: any, res) => {
  const { venueId, requestId, mode, rules, placement } = z
    .object({
      venueId: z.string(),
      requestId: z.string().uuid(),
      mode: z.enum(["local", "cpu"]).default("local"),
      // The highest rules tier the app plays; apps from before tiers send none and get Classic.
      rules: z.number().int().min(0).max(99).default(0),
      // The newest computer ball-in-hand placement the app plays; older apps send none.
      placement: z.number().int().min(0).max(99).default(0),
    })
    .parse(req.body);
  const v = venues.find((v) => v.id === venueId);
  if (!v) return res.status(404).json({ error: "Venue not found." });
  const u = await users.findOne({ _id: req.player._id });
  if (u.localMatch?.id === requestId)
    return res.json({ player: publicUser(u), match: u.localMatch });
  if ((u.localEntryIds || []).includes(requestId))
    return res.status(409).json({
      error:
        "This entry request has already been used. Choose the venue again.",
    });
  const lock = venueLock(u, v);
  if (lock) return res.status(403).json({ error: lock });
  const match = {
    id: requestId,
    venueId: v.id,
    entry: v.entry,
    mode,
    rules: Math.min(v.rules, rules),
    placement: mode === "cpu" ? Math.min(BOT_PLACEMENT, placement) : 0,
    opponent:
      mode === "cpu"
        ? makeCpu(u.stats || {}, randomBytes(4).readUInt32BE(), u.avatar)
        : null,
    // The rival's every decision is drawn from this seed, on the device and again here.
    seed: randomBytes(4).readUInt32BE(),
    status: "active",
    startedAt: new Date(),
  };
  const updated = await users.findOneAndUpdate(
    {
      _id: u._id,
      coins: { $gte: v.entry },
      "localMatch.status": { $ne: "active" },
      localEntryIds: { $ne: requestId },
    },
    {
      $inc: { coins: -v.entry },
      $set: { localMatch: match },
      // Retry protection only needs recent requests; the last 50 keep the player's document from
      // growing with every match they ever start (every request reads the whole document).
      $push: { localEntryIds: { $each: [requestId], $slice: -50 } } as any,
    },
    { returnDocument: "after" },
  );
  if (!updated)
    return res.status(409).json({
      error:
        u.localMatch?.status === "active"
          ? "Finish or quit your active local match first."
          : "Not enough coins for this venue.",
    });
  res.status(201).json({ player: publicUser(updated), match });
});
app.get("/local-matches/active", required, async (req: any, res) =>
  res.json(
    req.player.localMatch?.status === "active" ? req.player.localMatch : null,
  ),
);
const action = z.discriminatedUnion("t", [
  shotInput.extend({
    t: z.literal("shot"),
    pocket: z.number().int().min(0).max(5).optional(),
  }),
  z.object({
    t: z.literal("place"),
    x: z.number().finite(),
    z: z.number().finite(),
  }),
  z.object({
    t: z.literal("break"),
    choice: z.enum(["spot", "rerack", "opponent-break", "accept", "hand"]),
  }),
  z.object({ t: z.literal("timeout") }),
]);
app.post("/local-matches/:id/finish", required, async (req: any, res) => {
  const { outcome, actions } = z
    .object({
      outcome: z.enum(["won", "lost", "forfeit"]),
      actions: z.array(action).max(400).optional(),
    })
    .parse(req.body);
  const match = req.player.localMatch;
  const cpu = match?.mode === "cpu";
  const prefix = cpu ? "cpu" : "local";
  let won = outcome === "won";
  let verified = false;
  // A CPU win is only a win once the referee has replayed the whole rack: the rival's shots
  // are regenerated from the match seed, so the device cannot hand in a rival that missed.
  if (won && cpu && match?.id === req.params.id && match.status === "active") {
    if (!actions)
      return res
        .status(422)
        .json({ error: "This match has no shot record to verify." });
    try {
      const result = await replayCpuMatch(
        match.opponent,
        match.seed,
        actions,
        match.rules || 0,
        match.placement || 0,
      );
      verified = result.finished && result.winner === 0;
    } catch (e) {
      return res.status(422).json({ error: (e as Error).message });
    }
    if (!verified) won = false;
  }
  // A win seals a reward crate. Crates mint nothing on their own: one crate unlocks at a time,
  // so the coin rate is bounded by the clock rather than by how many wins a device claims.
  // Pass-and-play has no rival seed to replay, so its wins cannot be verified and seal nothing.
  const award = won && cpu ? crateAwardStage() : null;
  // A verified win takes the pot, both entries, as an online win does.
  const pot = award ? 2 * (match.entry || 0) : 0;
  const streak = {
    $cond: [
      {
        [won ? "$gt" : "$lt"]: [{ $ifNull: ["$stats.cpuStreak", 0] }, 0],
      },
      { $add: ["$stats.cpuStreak", won ? 1 : -1] },
      won ? 1 : -1,
    ],
  };
  const updated = await users.findOneAndUpdate(
    {
      _id: req.player._id,
      "localMatch.id": req.params.id,
      "localMatch.status": "active",
    },
    [
      {
        $set: {
          "localMatch.status": won
            ? "won"
            : outcome === "won"
              ? "lost"
              : outcome,
          "localMatch.verified": verified,
          "localMatch.endedAt": new Date(),
          [`stats.${prefix}Matches`]: {
            $add: [{ $ifNull: [`$stats.${prefix}Matches`, 0] }, 1],
          },
          [`stats.${prefix}${won ? "Wins" : "Losses"}`]: {
            $add: [
              { $ifNull: [`$stats.${prefix}${won ? "Wins" : "Losses"}`, 0] },
              1,
            ],
          },
          ...(cpu
            ? {
                // The last five results, 1 for a win: what a house opponent's strength follows.
                form: {
                  $slice: [
                    {
                      $concatArrays: [
                        { $ifNull: ["$form", []] },
                        [won ? 1 : 0],
                      ],
                    },
                    -5,
                  ],
                },
                // Every finished computer match drops coins into the piggy bank; a forfeit is
                // not a finished match.
                ...(outcome === "forfeit" ? {} : { piggy: piggyDeposit(won) }),
                "stats.cpuStreak": streak,
                // The longest run of verified wins, kept for the profile and the leaderboard.
                "stats.bestStreak": {
                  $max: [{ $ifNull: ["$stats.bestStreak", 0] }, streak],
                },
                // The longest run of losses, the honest half of the same record.
                "stats.worstStreak": {
                  $min: [{ $ifNull: ["$stats.worstStreak", 0] }, streak],
                },
              }
            : {}),
          ...(award
            ? {
                ...award.fields,
                coins: { $add: ["$coins", pot] },
                xp: { $add: [{ $ifNull: ["$xp", 0] }, CPU_WIN_XP] },
                // Only a refereed win counts toward an invite bonus: a quit or a thrown rack
                // (an early 8) takes a throwaway guest a minute.
                "stats.refereedWins": {
                  $add: [{ $ifNull: ["$stats.refereedWins", 0] }, 1],
                },
                "stats.coinsWon": {
                  $add: [{ $ifNull: ["$stats.coinsWon", 0] }, pot],
                },
                // A refereed win at a table counts toward opening the next one.
                [`venueWins.${match.venueId}`]: {
                  $add: [{ $ifNull: [`$venueWins.${match.venueId}`, 0] }, 1],
                },
              }
            : {}),
        },
      },
    ],
    { returnDocument: "after" },
  );
  // Missions and the pass count only the write that actually finished a CPU match, so a retried
  // request counts nothing twice, and only a refereed win counts as a win.
  if (updated?.localMatch?.mode === "cpu") {
    void track(db, updated._id, "match_played");
    if (verified) void track(db, updated._id, "match_won");
    void addPassXp(
      db,
      updated._id,
      DAILY.passXp.cpuMatch + (verified ? DAILY.passXp.verifiedWin : 0),
    );
  }
  // A third finished match can pay an invite bonus; read the player back if it did.
  const invited =
    !!updated &&
    cpu &&
    (await settleInvite(db, req.player._id).catch(() => false));
  const u =
    (!invited && updated) || (await users.findOne({ _id: req.player._id }));
  if (u.localMatch?.id !== req.params.id)
    return res.status(404).json({ error: "Match not found." });
  // Coins move only on a referee-verified CPU win; pass-and-play results never pay anything.
  const earned = (u.crates || []).find((c: any) => c.id === award?.crate.id);
  res.json({
    player: publicUser(u),
    match: u.localMatch,
    crate: earned ? publicCrate(earned) : null,
    verified,
    // Only a write that actually settled this match paid anything.
    pot: updated && award ? pot : 0,
    xp: updated && award ? CPU_WIN_XP : 0,
  });
});
app.post("/auth/guest", authLimit, async (req, res) => {
  const input = z.object({ adultConfirmed: z.literal(true) }).parse(req.body);
  const u = {
    _id: randomUUID(),
    name: "Rookie",
    country: "",
    avatar: 0,
    xp: 0,
    coins: 1000,
    rubies: 0,
    crates: [],
    completed: [],
    selectedTable: "heritage",
    providers: {},
    adultConfirmed: input.adultConfirmed,
    createdAt: new Date(),
    stats: { finishes: 0, shots: 0 },
  };
  await users.insertOne(u);
  res.status(201).json({ token: await issue(u._id), player: publicUser(u) });
});
app.post("/auth/challenge", authLimit, async (_req, res) => {
  const nonce = randomBytes(24).toString("hex");
  await nonces.insertOne({
    _id: hash(nonce),
    expiresAt: new Date(Date.now() + 300000),
  });
  res.json({ nonce });
});
app.post("/auth/provider", authLimit, async (req, res) => {
  const input = z
    .object({
      provider: z.enum(["google", "apple"]),
      idToken: z.string().min(20).max(12000),
      nonce: z.string().max(200).optional(),
      authorizationCode: z.string().min(1).max(4096).optional(),
      adultConfirmed: z.literal(true),
    })
    .parse(req.body);
  if (input.provider === "apple") {
    if (
      !input.nonce ||
      !(await nonces.findOneAndDelete({
        _id: hash(input.nonce),
        expiresAt: { $gt: new Date() },
      }))
    )
      return res
        .status(401)
        .json({ error: "Sign-in challenge expired. Try again." });
  }
  let identity;
  try {
    identity = await verifyIdentity(input.provider, input.idToken, input.nonce);
  } catch (e) {
    return res.status(401).json({ error: (e as Error).message });
  }
  let appleCredential;
  if (input.provider === "apple") {
    if (!input.authorizationCode || !identity.audience)
      return res
        .status(400)
        .json({ error: "Apple authorization code is required." });
    try {
      appleCredential = await exchangeAppleCode(
        input.authorizationCode,
        identity.audience,
        identity.subject,
        input.nonce!,
      );
    } catch {
      return res.status(503).json({
        error: "Apple sign-in could not be completed. Please try again.",
      });
    }
  }
  const field = `providers.${input.provider}`;
  let u = await users.findOne({ [field]: identity.subject });
  const current = await account(req);
  if (u?.suspended || current?.suspended)
    return res
      .status(403)
      .json({ error: suspendedMessage(u?.suspended ? u : current) });
  if (!u && current) {
    if (
      current.providers?.[input.provider] &&
      current.providers[input.provider] !== identity.subject
    )
      return res.status(409).json({
        error: "A different account is already linked. Sign out first.",
      });
    u = await users.findOneAndUpdate(
      { _id: current._id },
      { $set: { [field]: identity.subject } },
      { returnDocument: "after" },
    );
  }
  if (!u) {
    u = {
      _id: randomUUID(),
      name: (identity.name || "Player").slice(0, 24),
      country: "",
      avatar: 0,
      xp: 0,
      coins: 1000,
      rubies: 0,
      crates: [],
      completed: [],
      selectedTable: "heritage",
      providers: { [input.provider]: identity.subject },
      adultConfirmed: true,
      createdAt: new Date(),
      stats: { finishes: 0, shots: 0 },
    };
    await users.insertOne(u);
  }
  if (appleCredential)
    await users.updateOne({ _id: u._id }, { $set: { appleCredential } });
  // Existing registered accounts keep their progress; never silently overwrite or sum rewards.
  res.json({
    token: await issue(u._id),
    player: publicUser(u),
    switchedAccount: !!current && current._id !== u._id,
  });
});
app.get("/me", required, (req: any, res) => res.json(publicUser(req.player)));
app.patch("/me", required, async (req: any, res) => {
  const input = z
    .object({
      name: z
        .string()
        .trim()
        .min(2)
        .max(24)
        .regex(/^[\p{L}\p{N} _.'-]+$/u),
      country: z
        .string()
        .regex(/^[A-Z]{2}$/)
        .or(z.literal("")),
      avatar: z.number().int().min(0).max(16),
    })
    .strict()
    .parse(req.body);
  const u = await users.findOneAndUpdate(
    { _id: req.player._id },
    { $set: input },
    { returnDocument: "after" },
  );
  res.json(publicUser(u));
});
app.post("/me/table", required, async (req: any, res) => {
  const { tableId } = z.object({ tableId: z.string() }).parse(req.body);
  const table = venues.find((t) => t.id === tableId);
  if (!table) return res.status(404).json({ error: "Table not found." });
  const lock = venueLock(req.player, table);
  if (lock) return res.status(403).json({ error: lock });
  const u = await users.findOneAndUpdate(
    { _id: req.player._id },
    { $set: { selectedTable: table.id } },
    { returnDocument: "after" },
  );
  res.json(publicUser(u));
});
app.post("/auth/logout", required, async (req, res) => {
  await sessions.deleteOne({
    tokenHash: hash(req.headers.authorization!.slice(7)),
  });
  res.status(204).end();
});
app.delete("/me", required, async (req: any, res) => {
  if (req.body?.confirm !== "DELETE")
    return res.status(400).json({ error: "Type DELETE to confirm." });
  const id = req.player._id;
  if (req.player.providers?.apple) {
    try {
      await revokeAppleToken(
        req.player.appleCredential,
        req.player.providers.apple,
      );
    } catch {
      return res.status(503).json({
        error:
          "Apple authorization could not be revoked. Sign in with Apple again, then retry deletion.",
      });
    }
  }
  await deletePlayer(db, id);
  res.status(204).end();
});
app.post(
  "/practice/start",
  required,
  rateLimit({
    message: { error: "Too many requests. Please try again shortly." },
    windowMs: 60000,
    limit: 30,
  }),
  async (req: any, res) => {
    const { challengeId, tableId } = z
      .object({ challengeId: z.string(), tableId: z.string() })
      .parse(req.body);
    const challenge = [...challenges, ...cityChallenges].find(
        (c) => c.id === challengeId,
      ),
      table = venues.find((v) => v.id === tableId);
    if (!challenge || !table)
      return res.status(404).json({ error: "Challenge or table not found." });
    if (venueLock(req.player, table))
      return res.status(403).json({ error: "This table is still locked." });
    const ticket = {
      _id: randomUUID(),
      playerId: req.player._id,
      challengeId,
      expiresAt: new Date(Date.now() + 3600000),
    };
    await tickets.insertOne(ticket);
    res.status(201).json({ ticket: ticket._id, challenge });
  },
);
/**
 * Resident referee workers fed from one queue. Spawning a worker per verification recompiled the
 * engine every time; a resident one answers in milliseconds. Render's free instance is allowed
 * 0.15 of a CPU, so one worker is the default: a second would only split the same slice and add
 * its memory. REFEREE_WORKERS raises it on a plan with a whole CPU or more.
 *
 * A job that finds every worker busy waits its turn rather than being refused (a refused CPU win
 * sat unpaid), and its time budget starts when a worker picks it up. Only a queue this deep is
 * refused. A worker that overruns its budget is terminated and replaced, so a stuck replay cannot
 * wedge the queue.
 */
const REFEREES = Math.max(1, Number(process.env.REFEREE_WORKERS) || 1);
const REFEREE_QUEUE = 30;
type Referee = { worker: Worker; busy: boolean };
type Job = {
  job: any;
  ms: number;
  resolve: (value: any) => void;
  reject: (error: Error) => void;
};
const referees: Referee[] = [];
const waiting: Job[] = [];
// The bundle (dist/*.js, what production runs) is plain JavaScript; `npm run dev` and the tests
// run the TypeScript source through tsx.
const compiled = import.meta.url.endsWith(".js");
function spawnReferee(): Referee {
  const worker = new Worker(
    new URL(compiled ? "./worker.js" : "./worker.ts", import.meta.url),
    compiled ? {} : { execArgv: ["--import", "tsx"] },
  );
  worker.unref();
  return { worker, busy: false };
}
function referee(job: any, ms: number): Promise<any> {
  return new Promise((resolve, reject) => {
    if (waiting.length >= REFEREE_QUEUE)
      return reject(new Error("The referee is busy. Please retry shortly."));
    waiting.push({ job, ms, resolve, reject });
    dispatch();
  });
}
function dispatch() {
  while (waiting.length) {
    let ref = referees.find((r) => !r.busy);
    if (!ref && referees.length < REFEREES)
      referees.push((ref = spawnReferee()));
    if (!ref) return;
    run(ref, waiting.shift()!);
  }
}
function run(ref: Referee, { job, ms, resolve, reject }: Job) {
  ref.busy = true;
  let done = false;
  const finish = (error?: Error, value?: any, replace = false) => {
    if (done) return;
    done = true;
    clearTimeout(timer);
    ref.worker.off("message", onMessage);
    ref.worker.off("error", onError);
    ref.worker.off("exit", onExit);
    if (replace) {
      void ref.worker.terminate();
      referees.splice(referees.indexOf(ref), 1);
    } else ref.busy = false;
    error ? reject(error) : resolve(value);
    dispatch();
  };
  const timer = setTimeout(
    () => finish(new Error("Replay took too long."), undefined, true),
    ms,
  );
  const onMessage = (m: any) =>
    finish(m.error ? new Error(m.error) : undefined, m.result);
  const onError = (e: Error) => finish(e, undefined, true);
  const onExit = (code: number) =>
    finish(new Error(`Replay stopped (${code}).`), undefined, true);
  ref.worker.on("message", onMessage);
  ref.worker.on("error", onError);
  ref.worker.on("exit", onExit);
  ref.worker.postMessage(job);
}
const replay = (drill: string, shots: any[], targets: number[]) =>
  referee({ drill, shots, targets }, 12000);
const replayCpuMatch = (
  opponent: any,
  seed: number,
  actions: any[],
  rules: number,
  placement: number,
) => referee({ match: { opponent, seed, actions, rules, placement } }, 40000);
const replayLucky = (shot: object) => referee({ lucky: shot }, 12000);
app.post(
  "/practice/complete",
  required,
  rateLimit({
    message: { error: "Too many requests. Please try again shortly." },
    windowMs: 60000,
    limit: 10,
  }),
  async (req: any, res) => {
    const input = z
      .object({
        ticket: z.string().uuid(),
        shots: z.array(shot).min(1).max(12),
      })
      .strict()
      .parse(req.body);
    const ticket = await tickets.findOne({
      _id: input.ticket,
      playerId: req.player._id,
      expiresAt: { $gt: new Date() },
    });
    if (!ticket)
      return res
        .status(404)
        .json({ error: "Practice session expired. Start a new challenge." });
    const challenge = [...challenges, ...cityChallenges].find(
      (c) => c.id === ticket.challengeId,
    )!;
    let result;
    try {
      result = await replay(challenge.drill, input.shots, challenge.targets);
    } catch (e) {
      return res.status(422).json({ error: (e as Error).message });
    }
    // A refereed clear counts toward missions once per distinct run: the app retries the same
    // ticket and shots after a dropped response, and that is still one clear.
    void tickets
      .updateOne(
        { _id: ticket._id },
        { $addToSet: { runs: hash(JSON.stringify(input.shots)) } },
      )
      .then((r) => {
        if (r.modifiedCount) void track(db, req.player._id, "practice_clear");
      })
      .catch(() => {});
    const key = `practice:${challenge.id}`;
    const rewarded = await users.findOneAndUpdate(
      { _id: req.player._id, completed: { $ne: key } },
      {
        $addToSet: { completed: key },
        $inc: {
          xp: challenge.xp,
          coins: challenge.coins,
          "stats.coinsWon": challenge.coins,
          "stats.finishes": 1,
          "stats.shots": result.shots,
        },
      },
      { returnDocument: "after" },
    );
    await tickets.updateOne(
      { _id: ticket._id },
      { $set: { verified: true, result } },
    );
    // Re-clears keep paying XP, a bounded amount per day, so progression never stalls at
    // the six first clears. Coins stay first-clear only.
    const again = rewarded ? null : await grantReplayXp(req.player._id);
    res.json({
      verified: true,
      reward: rewarded
        ? { xp: challenge.xp, coins: challenge.coins }
        : { xp: again ? REPLAY_XP : 0, coins: 0 },
      player: publicUser(
        rewarded || again || (await users.findOne({ _id: req.player._id })),
      ),
    });
  },
);
async function grantReplayXp(playerId: string) {
  const day = dailyKey();
  const used = {
    $cond: [{ $eq: ["$xpDay", day] }, { $ifNull: ["$xpCount", 0] }, 0],
  };
  const allowed = { $lt: [used, DAILY_REPLAY_XP_LIMIT] };
  const u = await users.findOneAndUpdate(
    { _id: playerId },
    [
      {
        $set: {
          xp: { $cond: [allowed, { $add: ["$xp", REPLAY_XP] }, "$xp"] },
          xpDay: day,
          xpCount: { $cond: [allowed, { $add: [used, 1] }, used] },
          "stats.finishes": { $add: ["$stats.finishes", 1] },
        },
      },
    ],
    { returnDocument: "after" },
  );
  return u && u.xpCount <= DAILY_REPLAY_XP_LIMIT && u.xpDay === day ? u : null;
}
/**
 * Daily Shot: one seeded layout a day, the same for everyone, scored like an open event.
 * Entries reuse the competition ledger under the id `daily:<date>`.
 */
const dailyBoard = async (eventId: string, blocked: string[]) =>
  entries
    .aggregate([
      { $match: { eventId, score: { $exists: true } } },
      { $sort: { score: 1, submittedAt: 1 } },
      { $limit: 200 },
      {
        $lookup: {
          from: "players",
          localField: "playerId",
          foreignField: "_id",
          as: "player",
        },
      },
      { $unwind: "$player" },
      {
        $match: {
          "player.suspended": { $ne: true },
          "player._id": { $nin: blocked },
        },
      },
      { $limit: 20 },
      {
        $project: {
          _id: 0,
          playerId: "$player._id",
          name: "$player.name",
          country: "$player.country",
          shots: 1,
          score: 1,
          replay: 1,
        },
      },
    ])
    .toArray();
/**
 * The leader's replay is public so it can play as a ghost, which also makes it copyable.
 * A submission that repeats it shot for shot is refused: a tie by copy would still collect
 * the once-per-event coins.
 */
async function rejectCopiedLeader(
  res: any,
  eventId: string,
  playerId: string,
  shots: any[],
) {
  const leader = await entries.findOne(
    { eventId, playerId: { $ne: playerId }, score: { $exists: true } },
    { sort: { score: 1, submittedAt: 1 }, projection: { replay: 1 } },
  );
  const same =
    leader?.replay?.length === shots.length &&
    leader.replay.every((a: any, i: number) =>
      ["angle", "power", "side", "top"].every(
        (k) => Math.abs(a[k] - shots[i][k]) < 1e-6,
      ),
    );
  if (same)
    res.status(409).json({
      error:
        "That run repeats the leader's replay shot for shot. Play your own.",
    });
  return same;
}
const leaderReplay = (board: any[]) =>
  board.length && board[0].replay
    ? { name: board[0].name, shots: board[0].replay }
    : null;
const publicBoard = (board: any[]) => board.map(({ replay, ...row }) => row);
app.get("/daily", required, async (req: any, res) => {
  const date = dailyKey(),
    eventId = `daily:${date}`;
  const board = await dailyBoard(eventId, req.player.blockedPlayers || []);
  res.json({
    date,
    drill: eventId,
    targets: [1],
    xp: DAILY_SHOT_XP,
    played: (req.player.completed || []).includes(`daily-shot:${date}`),
    entry: await entries.findOne(
      { playerId: req.player._id, eventId },
      { projection: { shots: 1, score: 1 } },
    ),
    leaderboard: publicBoard(board),
    leaderReplay: leaderReplay(board),
  });
});
app.post(
  "/daily/submit",
  required,
  rateLimit({
    message: { error: "Too many requests. Please try again shortly." },
    windowMs: 60000,
    limit: 6,
  }),
  async (req: any, res) => {
    const input = z
      .object({ shots: z.array(shot).min(1).max(12) })
      .strict()
      .parse(req.body);
    const date = dailyKey(),
      eventId = `daily:${date}`;
    if (await rejectCopiedLeader(res, eventId, req.player._id, input.shots))
      return;
    let result;
    try {
      result = await replay(eventId, input.shots, [1]);
    } catch (e) {
      return res.status(422).json({ error: (e as Error).message });
    }
    await entries.updateOne(
      { playerId: req.player._id, eventId },
      {
        $setOnInsert: { _id: randomUUID(), joinedAt: new Date(), entry: 0 },
        $max: { attempts: 0 },
      },
      { upsert: true },
    );
    await entries.updateOne(
      {
        playerId: req.player._id,
        eventId,
        $or: [{ score: { $exists: false } }, { score: { $gt: result.score } }],
      },
      {
        $set: {
          score: result.score,
          shots: result.shots,
          replay: input.shots,
          submittedAt: new Date(),
        },
      },
    );
    const key = `daily-shot:${date}`;
    const rewarded = await users.findOneAndUpdate(
      { _id: req.player._id, completed: { $ne: key } },
      { $addToSet: { completed: key }, $inc: { xp: DAILY_SHOT_XP } },
      { returnDocument: "after" },
    );
    void track(db, req.player._id, "daily_shot");
    // Pass XP follows the once-a-day XP above; resubmitting a better run earns nothing more.
    if (rewarded) void addPassXp(db, req.player._id, DAILY.passXp.dailyShot);
    res.json({
      verified: true,
      result: { shots: result.shots, score: result.score },
      reward: { xp: rewarded ? DAILY_SHOT_XP : 0, coins: 0 },
      player: publicUser(
        rewarded || (await users.findOne({ _id: req.player._id })),
      ),
    });
  },
);
installRewards(app, db, required, publicUser);
installInvites(app, db, required, publicUser);
installDaily(app, db, required, publicUser, replayLucky);
installLeagues(app, db, required);
installStore(app, db, required, publicUser);
installAds(app, db, required);
// The match server starts once the app is listening, before any request can ask for it.
installPlatform(app, db, required, () => live.stats());
app.get("/tournaments/:id", required, async (req: any, res) => {
  const event = await events.findOne({
    id: req.params.id,
    status: { $ne: "draft" },
  });
  if (!event) return res.status(404).json({ error: "Event not found." });
  const board = await entries
    .aggregate([
      { $match: { eventId: event.id, score: { $exists: true } } },
      { $sort: { score: 1, submittedAt: 1 } },
      { $limit: 200 },
      {
        $lookup: {
          from: "players",
          localField: "playerId",
          foreignField: "_id",
          as: "player",
        },
      },
      { $unwind: "$player" },
      {
        $match: {
          "player.suspended": { $ne: true },
          "player._id": { $nin: req.player.blockedPlayers || [] },
        },
      },
      // Suspended and blocked players are removed before the board is cut, so a hidden entry
      // no longer occupies one of the twenty visible places.
      { $limit: 20 },
      {
        $project: {
          _id: 0,
          playerId: "$player._id",
          name: "$player.name",
          country: "$player.country",
          shots: 1,
          score: 1,
          replay: 1,
        },
      },
    ])
    .toArray();
  res.json({
    event: publicEvent(event),
    entry: await entries.findOne(
      { playerId: req.player._id, eventId: event.id },
      { projection: { replay: 0 } },
    ),
    leaderboard: publicBoard(board),
    leaderReplay: leaderReplay(board),
  });
});
app.post(
  "/tournaments/:id/enter",
  required,
  rateLimit({
    message: { error: "Too many requests. Please try again shortly." },
    windowMs: 60000,
    limit: 20,
  }),
  async (req: any, res) => {
    const event = await events.findOne({
      id: req.params.id,
      status: { $ne: "draft" },
    });
    if (!event) return res.status(404).json({ error: "Event not found." });
    if (!eventIsOpen(event))
      return res.status(409).json({
        error: "Registration is not open. No payment has been taken.",
      });
    if (levelOf(req.player.xp) < event.level)
      return res.status(403).json({ error: "Level requirement not met." });
    if (req.body?.acceptRules !== true)
      return res.status(400).json({ error: "Please accept the event rules." });
    const fee = Math.max(0, Math.floor(event.entry || 0));
    if (fee > 0) {
      // paidEvents makes the charge idempotent by construction: a retry, a duplicate tap or a
      // crash between charging and recording the entry can never take a second fee.
      const charged = await users.findOneAndUpdate(
        {
          _id: req.player._id,
          coins: { $gte: fee },
          paidEvents: { $ne: event.id },
        },
        { $inc: { coins: -fee }, $addToSet: { paidEvents: event.id } },
        { returnDocument: "after" },
      );
      if (!charged) {
        const current = await users.findOne({ _id: req.player._id });
        if (!(current.paidEvents || []).includes(event.id))
          return res.status(409).json({
            error: `This event costs ${fee} coins and your balance is ${current.coins}.`,
          });
      }
    }
    await entries.updateOne(
      { playerId: req.player._id, eventId: event.id },
      {
        $setOnInsert: {
          _id: randomUUID(),
          playerId: req.player._id,
          eventId: event.id,
          entry: fee,
          joinedAt: new Date(),
        },
      },
      { upsert: true },
    );
    res.json({
      joined: true,
      player: publicUser(await users.findOne({ _id: req.player._id })),
    });
  },
);
app.post(
  "/tournaments/:id/submit",
  required,
  rateLimit({
    message: { error: "Too many requests. Please try again shortly." },
    windowMs: 60000,
    limit: 6,
  }),
  async (req: any, res) => {
    const event = await events.findOne({
      id: req.params.id,
      status: { $ne: "draft" },
    });
    if (!event || !eventIsOpen(event))
      return res.status(409).json({ error: "Event is not open." });
    const input = z
      .object({ shots: z.array(shot).min(1).max(12) })
      .strict()
      .parse(req.body);
    if (
      !(await entries.findOne({ playerId: req.player._id, eventId: event.id }))
    )
      return res.status(403).json({ error: "Join the event first." });
    if (await rejectCopiedLeader(res, event.id, req.player._id, input.shots))
      return;
    let result;
    try {
      result = await replay(
        event!.drill || "pocket",
        input.shots,
        event!.targets || drillTargets[event!.drill] || [1],
      );
    } catch (e) {
      return res.status(422).json({ error: (e as Error).message });
    }
    await entries.updateOne(
      {
        playerId: req.player._id,
        eventId: event.id,
        $or: [{ score: { $exists: false } }, { score: { $gt: result.score } }],
      },
      {
        $set: {
          score: result.score,
          shots: result.shots,
          replay: input.shots,
          submittedAt: new Date(),
        },
      },
    );
    const key = `event:${event.id}`;
    const rewarded = await users.findOneAndUpdate(
      { _id: req.player._id, completed: { $ne: key } },
      {
        $addToSet: { completed: key },
        $inc: {
          coins: event.reward,
          "stats.coinsWon": event.reward,
          xp: EVENT_XP,
        },
      },
      { returnDocument: "after" },
    );
    res.json({
      verified: true,
      reward: {
        xp: rewarded ? EVENT_XP : 0,
        coins: rewarded ? event.reward : 0,
      },
      player: publicUser(
        rewarded || (await users.findOne({ _id: req.player._id })),
      ),
    });
  },
);
app.use((err: any, _req: any, res: any, _next: any) => {
  if (err instanceof z.ZodError)
    return res.status(400).json({ error: "Please check the supplied fields." });
  if (err?.code === 11000)
    return res
      .status(409)
      .json({ error: "That account or entry already exists. Please retry." });
  if (err?.type === "entity.parse.failed")
    return res.status(400).json({ error: "Invalid JSON request." });
  if (err?.type === "entity.too.large")
    return res.status(413).json({ error: "Request is too large." });
  console.error("API error", err?.name);
  res.status(500).json({ error: "Something went wrong. Please try again." });
});
const host = listenHost(process.env);
const server = app.listen(port, host, () =>
  console.log(`CueMaster API http://${host}:${port} · MongoDB connected`),
);
const live = installLive(server, db, {
  authenticate: playerForToken,
  publicUser,
  // An online result counts for missions, the pass and invites like a refereed CPU match, and
  // a matchmade one for the weekly league.
  onResult: (playerId, won, match) => {
    void track(db, playerId, "match_played");
    void track(db, playerId, "online_played");
    if (won) void track(db, playerId, "match_won");
    void addPassXp(
      db,
      playerId,
      DAILY.passXp.cpuMatch + (won ? DAILY.passXp.verifiedWin : 0),
    );
    void settleInvite(db, playerId).catch(() => {});
    if (!match.private) void recordLeague(db, playerId, match.pot);
  },
});
