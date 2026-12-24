import type { Db } from "mongodb";

/** Preserve balances during the switch to free play. An unfinished local
 * rack can resume, but a live rack cannot survive a process restart.
 * No completed result is changed. Each restoration is atomic per player,
 * including when startup is retried after a partial write. */
export async function recoverInterruptedRacks(db: Db, before = new Date()) {
  const users = db.collection<any>("players");
  const matches = db.collection<any>("liveMatches");
  await users.updateMany(
    { "localMatch.status": "active", "localMatch.entry": { $gt: 0 } },
    [
      {
        $set: {
          coins: { $add: [{ $ifNull: ["$coins", 0] }, "$localMatch.entry"] },
        },
      },
      { $unset: "localMatch.entry" },
    ],
  );
  for await (const rack of matches.find({
    status: { $in: ["active", "restoring"] },
    startedAt: { $lt: before },
    entry: { $gt: 0 },
  })) {
    if (!Number.isSafeInteger(rack.entry) || !Array.isArray(rack.players))
      continue;
    // Take the rack first: the server being replaced may be settling it at this moment.
    const taken = await matches.updateOne(
      { _id: rack._id, status: { $in: ["active", "restoring"] } },
      { $set: { status: "restoring" } },
    );
    if (!taken.matchedCount) continue;
    await users.updateMany(
      {
        _id: { $in: rack.players },
        house: { $ne: true },
        restoredRacks: { $ne: rack._id },
      },
      { $inc: { coins: rack.entry }, $addToSet: { restoredRacks: rack._id } },
    );
  }
  await matches.updateMany(
    {
      status: { $in: ["active", "restoring"] },
      startedAt: { $lt: before },
    },
    { $set: { status: "void", endedAt: before } },
  );
}
