import type { Tournament } from "./api";
export function eventState(t: Tournament, entered = false, now = Date.now()) {
  if (t.status === "closed" || (t.endsAt && Date.parse(t.endsAt) <= now))
    return "Closed";
  if (t.locked) return "Paused";
  if (t.status !== "open" || (t.startsAt && Date.parse(t.startsAt) > now))
    return "Upcoming";
  if (!entered && t.maxPlayers && (t.registered ?? 0) >= t.maxPlayers)
    return "Full";
  return "Open";
}

export function nextEventChange(events: readonly Tournament[], now: number) {
  let next = Infinity;
  for (const event of events) {
    if (event.status !== "open") continue;
    for (const date of [event.startsAt, event.endsAt]) {
      const at = date ? Date.parse(date) : NaN;
      if (at > now && at < next) next = at;
    }
  }
  return next;
}
