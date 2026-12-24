import { Platform } from "react-native";
import type { Today } from "./api";

/**
 * Local reminders: the crate that finished, the free coins that refilled, the streak about to
 * break. They are scheduled on the phone from times the server already sent, so nothing about
 * the player leaves the device and no push service is involved.
 *
 * Permission is asked once, at a moment the player has just started waiting for something,
 * never at launch. Every call is best-effort: a refused permission or a web build is a no-op.
 */
type Module = typeof import("expo-notifications");
let ready: Promise<Module | null> | null = null;
function load() {
  if (Platform.OS === "web") return Promise.resolve(null);
  ready ??= import("expo-notifications")
    .then(async (n) => {
      n.setNotificationHandler({
        handleNotification: async () => ({
          shouldShowBanner: true,
          shouldShowList: true,
          shouldPlaySound: false,
          shouldSetBadge: false,
        }),
      });
      if (Platform.OS === "android")
        await n.setNotificationChannelAsync("rewards", {
          name: "Rewards and reminders",
          importance: n.AndroidImportance.DEFAULT,
        });
      return n;
    })
    .catch(() => null);
  return ready;
}
async function allowed(ask: boolean) {
  const n = await load();
  if (!n) return null;
  try {
    const current = await n.getPermissionsAsync();
    if (current.granted) return n;
    if (!ask || !current.canAskAgain) return null;
    return (await n.requestPermissionsAsync()).granted ? n : null;
  } catch {
    return null;
  }
}
/** Schedule (or replace) one reminder. Same id, same slot: a newer time simply moves it. */
export async function remind(
  id: string,
  when: Date,
  title: string,
  body: string,
  ask = true,
) {
  // A time that has come (a video took the hour off, the crate opened early) clears the old one.
  if (when.getTime() <= Date.now() + 30_000) return forget(id);
  const n = await allowed(ask);
  if (!n) return;
  await n
    .scheduleNotificationAsync({
      identifier: id,
      content: { title, body },
      trigger: {
        type: n.SchedulableTriggerInputTypes.DATE,
        date: when,
        channelId: "rewards",
      },
    })
    .catch(() => {});
}
export async function forget(id: string) {
  const n = await load();
  await n?.cancelScheduledNotificationAsync(id).catch(() => {});
}
/** The Settings switch: asks for permission if it has not been refused, says whether it is on. */
export async function enableReminders() {
  return !!(await allowed(true));
}
/** Each visit pushes the "come back" nudge three days out, so only a lapsed player sees it. */
export function comeBack() {
  void remind(
    "comeback",
    new Date(Date.now() + 3 * 86_400_000),
    "Your table is waiting",
    "A fresh Daily Aim target is waiting. One rack?",
    false,
  );
}
/** The next refill of free coins. Collecting the gift is the moment to ask for permission. */
export function giftReminder(t: Today, ask: boolean) {
  if (t.gift.readyAt)
    void remind(
      "gift",
      new Date(t.gift.readyAt),
      "Free coins are ready",
      `Collect ${t.gift.coins} coins.`,
      ask,
    );
}
/**
 * Tomorrow's streak reward, about a day after this claim and never before the board resets, so
 * it always lands inside the one day that keeps the streak alive.
 */
export function streakReminder(next: number, resetsAt: string) {
  const at = Math.max(
    Date.now() + 22 * 3_600_000,
    Date.parse(resetsAt) + 3_600_000,
  );
  void remind(
    "streak",
    new Date(at),
    `Day ${next} reward is ready`,
    "Collect it today to keep your streak.",
  );
}
