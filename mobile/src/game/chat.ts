/**
 * Quick chat, the same on every table: canned lines, then emoji reactions. Friendly by
 * construction, so there is nothing to moderate. The match server sends these lists to online
 * apps; a match against the computer uses them as they are.
 */
export const EMOTES = [
  "Good shot!",
  "Nice try",
  "Well played",
  "Oops!",
  "Thinking…",
  "Good game",
];
/**
 * Emoji reactions, sent after the lines in the welcome so older apps (which list only `emotes`)
 * keep their menu as it was. Their ids follow on from the lines.
 */
export const EMOJIS = ["👍", "👏", "😂", "😮", "😅", "🔥", "😎", "🎱"];
/** Every choice by id: the lines, then the emoji. */
export const CHAT = [...EMOTES, ...EMOJIS];
export const GOOD_SHOT = EMOTES.indexOf("Good shot!"),
  OOPS = EMOTES.indexOf("Oops!"),
  GOOD_GAME = EMOTES.indexOf("Good game"),
  THUMBS_UP = EMOTES.length;
/** How often a rival speaks up, online (a house player) or on this phone (the computer). */
export const RIVAL_CHAT = {
  /** After the player pots two or more in one shot. */
  goodShot: 0.35,
  /** After the rival's own foul. */
  oops: 0.4,
  /** Once the rack is over. */
  goodGame: 0.5,
  /** In answer to the player's line, after a moment. */
  reply: 0.45,
  replyMs: [1200, 2600] as const,
};
/** The rival's answer to a line: a good game for a good game, otherwise a thumbs up. */
export const rivalReply = (id: number) =>
  id === GOOD_GAME ? GOOD_GAME : THUMBS_UP;
