import { Platform } from "react-native";
import * as Haptics from "expo-haptics";
import { useKeepAwake } from "expo-keep-awake";
import { sfx, type Sound } from "./sound";

/**
 * Touch feel for the club.
 *
 * A tap that answers back is most of what separates a game from a form. Haptics are native
 * only and every call is best-effort: a device without a taptic engine, or a simulator, must
 * never surface an error for a button press.
 */
export const tap = () => {
  sfx("tap", 0.35);
  if (Platform.OS === "web") return;
  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
};
export const commit = () => {
  if (Platform.OS === "web") return;
  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
};
/** A success: the haptic, and the reward chime unless a moment has its own sound. */
export const celebrate = (sound: Sound = "reward") => {
  sfx(sound, 0.8);
  if (Platform.OS === "web") return;
  Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(
    () => {},
  );
};
/** A lost rack: the defeat sting and one heavy tap. */
export const defeat = () => {
  sfx("lose", 0.75);
  if (Platform.OS === "web") return;
  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy).catch(() => {});
};
/** The table comes back to this player after the opponent's shot. */
export const yourTurn = () => {
  sfx("turn", 0.6);
  if (Platform.OS === "web") return;
  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
};
/** The opening break is this player's: the turn sound and two heavy taps, unlike any other. */
export const youBreak = () => {
  sfx("turn", 0.7);
  if (Platform.OS === "web") return;
  const hit = () =>
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy).catch(() => {});
  hit();
  setTimeout(hit, 160);
};
export const warn = () => {
  sfx("error", 0.6);
  if (Platform.OS === "web") return;
  Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(
    () => {},
  );
};
/** Holds the screen on while the component is mounted (the app root). Native only. */
export const useAwake: (tag: string) => void =
  Platform.OS === "web"
    ? () => {}
    : (tag) => useKeepAwake(tag, { suppressDeactivateWarnings: true });
