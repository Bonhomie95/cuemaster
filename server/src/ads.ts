import { createVerify, randomUUID } from "node:crypto";
import type { Express, RequestHandler } from "express";
import type { Db } from "mongodb";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import { DAILY_VIDEO_LIMIT, readyAt } from "./rewards";
import { DAILY } from "./daily";

/**
 * Rewarded video, verified by AdMob rather than by the phone.
 *
 * The phone can always lie about having watched an advert, so it never grants anything. The
 * flow is:
 *   1. the app asks for a ticket before it shows the advert;
 *   2. the ticket id travels to AdMob as the SSV `user_id`;
 *   3. AdMob calls `/ads/reward` with an ECDSA signature over the query string;
 *   4. we verify that signature against Google's published keys and only then redeem the ticket.
 *
 * Google's verifier keys: https://gstatic.com/admob/reward/verifier-keys.json
 * A callback cannot reach a laptop, so in development a ticket may also be redeemed by the app
 * that owns it. Production refuses that path unless the owner opens it for a test period —
 * see `clientRedeemAllowed`.
 */
const KEYS_URL =
  process.env.ADS_VERIFIER_KEYS_URL ||
  "https://gstatic.com/admob/reward/verifier-keys.json";
type VerifierKey = { keyId: number; pem: string; base64: string };
let cached: { at: number; keys: VerifierKey[] } | null = null;

async function verifierKeys(): Promise<VerifierKey[]> {
  if (cached && Date.now() - cached.at < 3600_000) return cached.keys;
  const response = await fetch(KEYS_URL);
  if (!response.ok) throw new Error("Verifier keys unavailable.");
  const body = (await response.json()) as { keys: VerifierKey[] };
  cached = { at: Date.now(), keys: body.keys || [] };
  return cached.keys;
}

/**
 * AdMob signs everything before `&signature=`, and sends the signature and key id last.
 * Rebuilding the string from parsed parameters would reorder them, so slice the raw query.
 */
export function signedPortion(rawQuery: string) {
  const at = rawQuery.indexOf("&signature=");
  return at === -1 ? null : rawQuery.slice(0, at);
}
export async function verifyAdCallback(rawQuery: string) {
  const signed = signedPortion(rawQuery);
  if (!signed) return false;
  const params = new URLSearchParams(rawQuery);
  const signature = params.get("signature"),
    keyId = params.get("key_id");
  if (!signature || !keyId) return false;
  const key = (await verifierKeys()).find((k) => String(k.keyId) === keyId);
  if (!key) return false;
  return createVerify("SHA256")
    .update(signed)
    .verify(key.pem, Buffer.from(signature, "base64url"));
}
export const adsConfigured = () => !!process.env.ADS_PROVIDER;
/**
 * Who may let the app redeem its own ticket: a deployment AdMob cannot call back into (a
 * laptop), and production only while ADS_CLIENT_REDEEM=1. That switch is for a test period on
 * Google's sample ad units, which never call back, so testers' videos would otherwise pay
 * nothing. While it is on, a modified app could claim a video it skipped; the daily caps still
 * bound what any player can collect. Turn it off once real ad units with the callback ship.
 */
export const clientRedeemAllowed = (env = process.env) =>
  env.NODE_ENV !== "production" || env.ADS_CLIENT_REDEEM === "1";

export function installAds(app: Express, db: Db, required: RequestHandler) {
  const tickets = db.collection<any>("adTickets"),
    users = db.collection<any>("players");
  /** What a video can earn one more of: a wheel spin or a Lucky Shot, each capped per day. */
  const tokens: Record<
    string,
    { tokens: string; day: string; count: string; cap: number; used: string }
  > = {
    spin: {
      tokens: "spinTokens",
      day: "spinAdDay",
      count: "spinAdCount",
      cap: DAILY.spins.adPerDay,
      used: "Today's video spins are used. More tomorrow.",
    },
    lucky: {
      tokens: "luckyTokens",
      day: "luckyAdDay",
      count: "luckyAdCount",
      cap: DAILY.lucky.adPerDay,
      used: "Today's video shots are used. More tomorrow.",
    },
  };

  app.post(
    "/ads/reward-ticket",
    required,
    rateLimit({
      message: { error: "Too many requests. Please try again shortly." },
      windowMs: 60000,
      limit: 12,
    }),
    async (req: any, res) => {
      if (!adsConfigured())
        return res
          .status(409)
          .json({ error: "Video rewards are not available yet." });
      // A ticket pays for one thing: an hour off a started crate, one extra wheel spin or Lucky
      // Shot, or a handful of coins for a player who is short of an entry fee.
      const input = z
        .union([
          z.object({ crateId: z.string().uuid() }).strict(),
          z.object({ purpose: z.enum(["spin", "lucky", "coins"]) }).strict(),
        ])
        .parse(req.body);
      // Refuse before the advert rather than after it: a capped day would pay nothing.
      // `redeem()` enforces the same caps again inside its own write.
      const day = new Date().toISOString().slice(0, 10);
      const token = "purpose" in input ? tokens[input.purpose] : undefined;
      if (token) {
        const used =
          req.player[token.day] === day ? req.player[token.count] || 0 : 0;
        if (used >= token.cap)
          return res.status(409).json({ error: token.used });
      } else if ("purpose" in input) {
        const used =
          req.player.coinAdDay === day ? req.player.coinAdCount || 0 : 0;
        if (used >= DAILY.videoCoins.perDay)
          return res.status(409).json({
            error: "Today's free-coin videos are used. More tomorrow.",
          });
      } else {
        const crate = (req.player.crates || []).find(
          (c: any) => c.id === input.crateId,
        );
        if (!crate?.unlockAt)
          return res
            .status(409)
            .json({ error: "Start the crate before speeding it up." });
        if (readyAt(crate)!.getTime() <= Date.now())
          return res
            .status(409)
            .json({ error: "This crate is ready to open." });
        const used =
          req.player.videoDay === day ? req.player.videoCount || 0 : 0;
        if (used >= DAILY_VIDEO_LIMIT)
          return res.status(409).json({
            error: "Today's crate videos are used. More tomorrow.",
          });
      }
      const ticket = {
        _id: randomUUID(),
        playerId: req.player._id,
        ...("purpose" in input
          ? { purpose: input.purpose }
          : { purpose: "crate", crateId: input.crateId }),
        redeemed: false,
        createdAt: new Date(),
        expiresAt: new Date(Date.now() + 15 * 60000),
      };
      await tickets.insertOne(ticket);
      res.status(201).json({
        ticket: ticket._id,
        clientRedeem: clientRedeemAllowed(),
      });
    },
  );

  /** AdMob's server-side verification callback. Unauthenticated by design; the signature is the proof. */
  app.get(
    "/ads/reward",
    rateLimit({ windowMs: 60000, limit: 120, message: {} }),
    async (req: any, res) => {
      const rawQuery = req.originalUrl.split("?")[1] || "";
      let valid = false;
      try {
        valid = await verifyAdCallback(rawQuery);
      } catch {
        return res.status(503).end();
      }
      if (!valid) return res.status(403).end();
      const ticketId = new URLSearchParams(rawQuery).get("user_id") || "";
      await redeem(ticketId);
      // AdMob retries anything that is not a 2xx, and a redeemed ticket is a success.
      res.status(200).end();
    },
  );

  /**
   * Redeem one ticket: one hour off its crate, or one extra spin or Lucky Shot.
   *
   * The ticket burn is the idempotency key: one signed callback, one grant. The daily cap is
   * then applied inside a single pipeline update, because two callbacks arriving together used
   * to read the same `videoCount` and both write `used + 1`, which let a player race past the
   * cap. `$map` rewrites the matching crate in place; a pipeline update has no positional `$`.
   */
  async function redeem(ticketId: string) {
    const ticket = await tickets.findOneAndUpdate(
      { _id: ticketId, redeemed: false, expiresAt: { $gt: new Date() } },
      { $set: { redeemed: true, redeemedAt: new Date() } },
    );
    if (!ticket) return false;
    const day = new Date().toISOString().slice(0, 10);
    const token = tokens[ticket.purpose];
    if (token) {
      // One token per ticket, capped per day inside a single write like the crate path below,
      // so concurrent callbacks cannot both read the same count and grant past the cap.
      const used = {
        $cond: [
          { $eq: [`$${token.day}`, day] },
          { $ifNull: [`$${token.count}`, 0] },
          0,
        ],
      };
      const allowed = { $lt: [used, token.cap] };
      const prior = await users.findOneAndUpdate({ _id: ticket.playerId }, [
        {
          $set: {
            [token.tokens]: {
              $add: [
                { $ifNull: [`$${token.tokens}`, 0] },
                { $cond: [allowed, 1, 0] },
              ],
            },
            [token.day]: day,
            [token.count]: { $cond: [allowed, { $add: [used, 1] }, used] },
          },
        },
      ]);
      if (!prior) return false;
      return (
        (prior[token.day] === day ? prior[token.count] || 0 : 0) < token.cap
      );
    }
    if (ticket.purpose === "coins") {
      const watched = {
        $cond: [
          { $eq: ["$coinAdDay", day] },
          { $ifNull: ["$coinAdCount", 0] },
          0,
        ],
      };
      const allowed = { $lt: [watched, DAILY.videoCoins.perDay] };
      const prior = await users.findOneAndUpdate({ _id: ticket.playerId }, [
        {
          $set: {
            coins: {
              $add: [
                { $ifNull: ["$coins", 0] },
                { $cond: [allowed, DAILY.videoCoins.coins, 0] },
              ],
            },
            coinAdDay: day,
            coinAdCount: {
              $cond: [allowed, { $add: [watched, 1] }, watched],
            },
          },
        },
      ]);
      if (!prior) return false;
      return (
        (prior.coinAdDay === day ? prior.coinAdCount || 0 : 0) <
        DAILY.videoCoins.perDay
      );
    }
    const now = new Date();
    const held = { $ifNull: ["$crates", []] };
    const used = {
      $cond: [{ $eq: ["$videoDay", day] }, { $ifNull: ["$videoCount", 0] }, 0],
    };
    const grant = {
      $and: [
        { $lt: [used, DAILY_VIDEO_LIMIT] },
        {
          // Only a crate still running its timer can take another hour off.
          $in: [
            ticket.crateId,
            {
              $map: {
                input: {
                  $filter: {
                    input: held,
                    as: "c",
                    cond: {
                      $gt: [
                        {
                          $subtract: [
                            "$$c.unlockAt",
                            {
                              $multiply: [
                                { $ifNull: ["$$c.hoursOff", 0] },
                                3600000,
                              ],
                            },
                          ],
                        },
                        now,
                      ],
                    },
                  },
                },
                as: "c",
                in: "$$c.id",
              },
            },
          ],
        },
      ],
    };
    const before = await users.findOneAndUpdate({ _id: ticket.playerId }, [
      {
        $set: {
          crates: {
            $map: {
              input: held,
              as: "c",
              in: {
                $cond: [
                  {
                    $and: [grant, { $eq: ["$$c.id", ticket.crateId] }],
                  },
                  {
                    $mergeObjects: [
                      "$$c",
                      {
                        hoursOff: {
                          $add: [{ $ifNull: ["$$c.hoursOff", 0] }, 1],
                        },
                      },
                    ],
                  },
                  "$$c",
                ],
              },
            },
          },
          videoDay: day,
          videoCount: { $cond: [grant, { $add: [used, 1] }, used] },
        },
      },
    ]);
    if (!before) return false;
    const usedBefore = before.videoDay === day ? before.videoCount || 0 : 0;
    return (
      usedBefore < DAILY_VIDEO_LIMIT &&
      (before.crates || []).some(
        (c: any) =>
          c.id === ticket.crateId &&
          !!c.unlockAt &&
          readyAt(c)!.getTime() > now.getTime(),
      )
    );
  }

  /** Development only: the app redeems the ticket it was issued, because no callback can arrive. */
  app.post("/ads/reward-ticket/:id/redeem", required, async (req: any, res) => {
    if (!clientRedeemAllowed())
      return res
        .status(403)
        .json({ error: "Rewards are granted by the ad network." });
    const ticket = await tickets.findOne({
      _id: req.params.id,
      playerId: req.player._id,
    });
    if (!ticket) return res.status(404).json({ error: "Ticket not found." });
    const granted = await redeem(req.params.id);
    if (!granted)
      return res.status(409).json({
        error: "This reward was already used, or the daily limit is reached.",
      });
    res.json({ granted: true });
  });
}
