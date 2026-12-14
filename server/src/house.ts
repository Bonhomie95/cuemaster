import { createHash } from "node:crypto";
import type { Db } from "mongodb";
import {
  planCpuShot,
  cpuPlacement,
  planPlacement,
  formSkill,
  type CpuStyle,
} from "../../mobile/src/game/cpu";
import type { Session, Action } from "../../mobile/src/game/session";
import { venues } from "./catalog";
import { RIVAL_CHAT } from "../../mobile/src/game/chat";

/**
 * House players: the club's own accounts, seated against a player when nobody else is waiting.
 *
 * Each one is a real player document (a name, a flag, a level, a trophy count that moves with
 * every result), so profile cards, leaderboards and rematches work exactly as they do for any
 * account. Inside the game nothing marks them; the Terms of Service and the store review notes
 * are where the arrangement is stated, as the owner decided on 2026-10-29.
 *
 * They play on the same engine as everything else, at a strength set by the opponent's last
 * five results, so a player on a losing run meets a softer game and a player on a roll meets a
 * harder one. `HOUSE` holds every number worth tuning.
 */
export const HOUSE = {
  /** Seconds a queued player waits for a person before a house player is seated. */
  waitMs: [6_000, 9_000] as const,
  /** Thinking time before a shot, and before a placement or break decision. */
  thinkMs: [2_600, 6_500] as const,
  quickMs: [1_200, 2_400] as const,
  /** How the house reacts after the rack: offer a rematch, accept one, or wander off. */
  rematchOffer: 0.3,
  rematchAccept: 0.65,
  leaveAfterMs: [8_000, 14_000] as const,
  /** When a house player speaks up: the same odds as the computer on the phone. */
  emote: RIVAL_CHAT,
};
/**
 * The house's cue as its opponent sees it: a swing onto the line the short way round that
 * stops a touch short, a settle onto it, a draw back and a hold, then the shot at `strikeAt`.
 * The exact line goes out a second before the strike, so the phone's cue is on it when it plays.
 */
export function houseAim(
  from: number,
  shot: { angle: number; power: number },
  startAt: number,
  strikeAt: number,
  random = Math.random,
) {
  const turn = Math.atan2(
      Math.sin(shot.angle - from),
      Math.cos(shot.angle - from),
    ),
    short =
      Math.sign(turn) * Math.min(Math.abs(turn), 0.035 + random() * 0.035),
    settleAt = strikeAt - 1000,
    swingEnd = settleAt - 350,
    swingMs = Math.max(
      0,
      Math.min(700 + Math.min(1, Math.abs(turn)) * 500, swingEnd - startAt),
    ),
    steps: { at: number; angle: number; power: number }[] = [];
  for (let k = 1; k <= 10; k++) {
    const t = k / 10;
    steps.push({
      at: swingEnd - swingMs * (1 - t),
      angle: from + (turn - short) * t * t * (3 - 2 * t),
      power: 0,
    });
  }
  steps.push({ at: settleAt, angle: shot.angle, power: 0 });
  [0.35, 0.7, 0.9].forEach((p, k) =>
    steps.push({
      at: strikeAt - 650 + k * 150,
      angle: shot.angle,
      power: shot.power * p,
    }),
  );
  return steps;
}
export const between = (
  [low, high]: readonly [number, number],
  random = Math.random,
) => low + random() * (high - low);

type Entry = {
  slug: string;
  name: string;
  country: string;
  avatar: number;
  style: CpuStyle;
  cue: "club" | "precision" | "master";
  trophies: number;
  xp: number;
};
const e = (
  slug: string,
  name: string,
  country: string,
  avatar: number,
  style: CpuStyle,
  cue: Entry["cue"],
  trophies: number,
  xp: number,
): Entry => ({ slug, name, country, avatar, style, cue, trophies, xp });
/**
 * The regulars: handles, not full names, since that is what real accounts look like, from all
 * over the world, with the same looks a player can pick (the two portraits and the fifteen
 * balls). A slug seeds an account's id for good: a renamed regular keeps its slug, its account
 * and its record, and takes the name, flag and look written here on the next start.
 */
export const ROSTER: Entry[] = [
  e("kofi-cues", "KofiCues", "GH", 0, "steady", "club", 88, 390),
  e("wanjiru", "Wanjiru254", "KE", 1, "steady", "club", 104, 450),
  e("thabo-m", "Thabo_M", "ZA", 8, "safe", "precision", 152, 660),
  e("omar-cairo", "OmarCairo", "EG", 5, "power", "club", 120, 520),
  e("youssef-8", "Youssef8", "MA", 10, "spin", "precision", 176, 760),
  e("jamie-uk", "JamieUK", "GB", 3, "steady", "club", 92, 400),
  e("callum-s", "callum_s", "GB", 14, "safe", "precision", 198, 840),
  e("marcus-nyc", "MarcusNYC", "US", 0, "power", "master", 288, 1180),
  e("tyler-d", "TylerD", "US", 11, "steady", "club", 44, 210),
  e("arjun-p", "ArjunP", "IN", 6, "spin", "club", 68, 300),
  e("priya-cue", "PriyaCue", "IN", 1, "safe", "precision", 140, 600),
  e("rafa-br", "RafaBR", "BR", 9, "power", "club", 112, 480),
  e("jhun-ph", "JhunPH", "PH", 4, "steady", "club", 60, 270),
  e("budi-id", "Budi_ID", "ID", 12, "safe", "club", 32, 170),
  e("femi-f", "FemiFire", "NG", 15, "power", "precision", 244, 1000),
  e("mo-dubai", "MoDubai", "AE", 16, "safe", "master", 326, 1340),
  e("hana-tk", "HanaTK", "JP", 1, "steady", "precision", 204, 860),
  e("lea-paris", "LeaParis", "FR", 7, "spin", "club", 84, 370),
  e("tunde-b", "Mateo_R", "MX", 2, "steady", "club", 48, 230),
  e("chidi-king", "KingLuka", "HR", 13, "power", "precision", 160, 740),
  e("amaka-x", "sofia_x", "IT", 1, "spin", "club", 72, 310),
  e("emeka9", "Emre9", "TR", 9, "safe", "club", 24, 150),
  e("yemi-pots", "MinjunPots", "KR", 11, "steady", "precision", 210, 880),
  e("funke-o", "Freya.O", "SE", 6, "spin", "club", 96, 420),
  e("kunle-snooks", "KlausSnooks", "DE", 8, "power", "master", 310, 1260),
  e("ngozi-a", "Natalia_A", "PL", 1, "safe", "club", 40, 190),
  e("bolu-breaks", "BrunoBreaks", "PT", 2, "power", "club", 128, 560),
  e("ifeanyi-c", "ivan.c", "BG", 14, "steady", "precision", 184, 790),
  e("segun-lagos", "SantiLima", "PE", 3, "safe", "club", 64, 280),
  e("temi-t", "TaliaT", "AR", 10, "spin", "club", 16, 120),
  e("zainab-k", "AyeshaK", "PK", 1, "steady", "precision", 168, 720),
  e("dayo-d", "DiegoD", "CO", 5, "spin", "club", 20, 140),
  e("adaeze", "Amelie_", "CA", 12, "power", "club", 136, 580),
  e("ama-serwaa", "AstridS", "NO", 7, "safe", "club", 56, 260),
  e("kwame-k", "Jake_K", "AU", 15, "power", "precision", 232, 960),
  e("naomi-g", "NoaG", "NL", 4, "safe", "club", 52, 240),
  e("akosua", "AoifeM", "IE", 1, "spin", "club", 76, 330),
  e("otieno", "OliverJ", "NZ", 16, "spin", "club", 36, 180),
  e("lerato", "LinhP", "VN", 13, "steady", "club", 80, 350),
  e("sipho", "SomchaiT", "TH", 6, "steady", "club", 100, 440),
  e("wei-li", "WeiLi88", "CN", 8, "steady", "precision", 148, 640),
  e("jun-tan", "Jun.Tan", "SG", 3, "safe", "club", 58, 250),
  e("faris-m", "FarisM", "MY", 11, "power", "club", 30, 160),
  e("hamza-s", "Hamza_S", "SA", 0, "spin", "precision", 192, 820),
  e("karim-b", "Karim.B", "DZ", 9, "safe", "club", 28, 150),
  e("lukas-w", "LukasW", "AT", 4, "steady", "club", 70, 310),
  e("mikkel-d", "MikkelD", "DK", 12, "power", "precision", 216, 900),
  e("jakub-n", "JakubN", "CZ", 2, "spin", "club", 46, 220),
  e("dimitris-p", "DimitrisP", "GR", 14, "safe", "precision", 156, 680),
  e("pablo-m", "PabloM", "ES", 5, "power", "club", 108, 470),
  e("camila-v", "Camila.V", "CL", 1, "steady", "club", 62, 280),
  e("valen-uy", "ValenUY", "UY", 10, "spin", "club", 22, 130),
  e("gabi-ro", "Gabi_RO", "RO", 7, "safe", "club", 86, 380),
  e("bence-h", "BenceH", "HU", 13, "steady", "precision", 172, 740),
  e("ethan-c", "EthanC", "CA", 3, "power", "club", 98, 430),
  e("chloe-b", "Chloe_B", "US", 1, "spin", "club", 54, 250),
  e("zoe-l", "ZoeL", "AU", 6, "safe", "club", 34, 170),
  e("hiro-s", "HiroS", "JP", 16, "power", "master", 298, 1220),
  e("rizky-a", "RizkyA", "ID", 2, "spin", "club", 42, 200),
  e("sami-f", "SamiF", "FI", 11, "safe", "precision", 188, 800),
  e("ines-r", "InesR", "BE", 15, "steady", "club", 66, 290),
  e("rahul-v", "RahulV", "IN", 8, "power", "club", 116, 500),
  e("tariq-j", "Tariq_J", "JO", 4, "steady", "precision", 220, 920),
  e("big-dre", "Big_Dre", "US", 0, "power", "master", 318, 1300),
];

/** A stable id that looks like every other player's id. */
export const houseId = (slug: string) => {
  const h = createHash("sha256")
    .update("cuemaster-house:" + slug)
    .digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
};
const COINS = 200_000;

/** Create any house account that is missing. Existing ones keep the record they have built. */
export async function ensureHouse(db: Db) {
  const users = db.collection<any>("players");
  const base = Date.now() - 70 * 86_400_000;
  // One round trip for the whole roster; this runs on every (cold) start.
  await users.bulkWrite(
    ROSTER.map((r, i) => {
      const played = Math.round(r.trophies / 12) + 6;
      const wins = Math.round(played * 0.52);
      return {
        updateOne: {
          filter: { _id: houseId(r.slug) },
          update: {
            $set: { name: r.name, country: r.country, avatar: r.avatar },
            $setOnInsert: {
              house: true,
              houseStyle: r.style,
              xp: r.xp,
              trophies: r.trophies,
              rubies: 0,
              crates: [],
              completed: [],
              selectedTable:
                venues
                  .filter((v) => v.level <= 1 + Math.floor(r.xp / 100))
                  .at(-1)?.id || "heritage",
              selectedCue: r.cue,
              ownedCues: ["club", "precision", "master"].slice(
                0,
                ["club", "precision", "master"].indexOf(r.cue) + 1,
              ),
              providers: {},
              adultConfirmed: true,
              createdAt: new Date(base + (i / ROSTER.length) * 64 * 86_400_000),
              stats: {
                finishes: Math.round(r.xp / 60),
                shots: Math.round(r.xp / 4),
                onlineMatches: played,
                onlineWins: wins,
                onlineLosses: played - wins,
                coinsWon: wins * 180,
              },
            },
            // Entries are charged like anyone's; the balance is simply never allowed to run dry.
            $max: { coins: COINS },
          },
          upsert: true,
        },
      };
    }),
  );
}

/**
 * Pick an opponent for a player: one of the six nearest by trophies that is free, not blocked
 * and not the one they just played, with its strength set from the player's recent form and
 * the room (the higher venues' regulars are better players).
 */
export async function pickHouse(
  db: Db,
  player: { id: string; trophies: number; form: number[]; blocked: string[] },
  venueId: string,
  busy: Iterable<string>,
  avoid?: string,
  random = Math.random,
) {
  const users = db.collection<any>("players");
  const taken = new Set([...busy, ...player.blocked, avoid || "", player.id]);
  const pool = (await users.find({ house: true }).toArray()).filter(
    (u) => !taken.has(u._id),
  );
  if (!pool.length) return null;
  pool.sort(
    (a, b) =>
      Math.abs((a.trophies || 0) - player.trophies) -
      Math.abs((b.trophies || 0) - player.trophies),
  );
  const near = pool.slice(0, 6);
  const doc = near[Math.floor(random() * near.length)];
  const venue = venues.find((v) => v.id === venueId);
  return {
    doc,
    style: (doc.houseStyle || "steady") as CpuStyle,
    skill: formSkill(player.form, venues.indexOf(venue!) + 1 || 1, random),
  };
}

/** What the house does with the table it holds: a placement or a shot. */
export function houseTurn(
  s: Session,
  skill: number,
  style: CpuStyle,
  random = Math.random,
): Action | null {
  // Ball in hand goes behind a ball for a straight pot, as a person would put it. The server
  // sends the exact spot, so every app version shows it the same way.
  if (s.placement) {
    const pos =
      planPlacement(
        s.world.balls,
        s.progress,
        s.headStringPlacement,
        skill,
        random,
        style,
      ) || cpuPlacement(s.world.balls, s.headStringPlacement);
    return pos ? { t: "place", x: pos.x, z: pos.z } : null;
  }
  return {
    t: "shot",
    ...planCpuShot(
      s.world.balls,
      s.progress,
      skill,
      s.drill === "break" && s.shots === 0,
      random,
      style,
    ),
  };
}
