import React, { useEffect, useRef, useState } from "react";
import {
  Animated,
  Easing,
  Image,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from "react-native";
import Feather from "@expo/vector-icons/Feather";
import { LinearGradient } from "expo-linear-gradient";
import { icons } from "./art";
import { Avatar } from "./avatar";
import { flag } from "./api";
import { Press, Enter, CountUp, Pulse, Tap } from "./motion";
import { celebrate, defeat } from "./feedback";
import { sfx } from "./sound";
import { afterWin } from "./rating";
import CoinPurse from "./CoinPurse";
import { session } from "../game/session";
import {
  CHAT,
  GOOD_GAME,
  GOOD_SHOT,
  OOPS,
  RIVAL_CHAT,
  rivalReply,
} from "../game/chat";

/**
 * The moments around a match: the VS card before the break, the result after the last ball,
 * and the small social signals in between (quick chat, an opponent who dropped). Kept out of
 * TableGame so the table screen stays about the table.
 */
export type Seat = {
  name: string;
  avatar: number;
  country?: string;
  caption: string;
};

/** Two player cards slide in from the edges and meet at a VS mark. */
export function VsIntro({
  until,
  me,
  them,
  title,
  formatLabel,
}: {
  until: number;
  me: Seat;
  them: Seat;
  title: string;
  formatLabel: string;
}) {
  const [visible, setVisible] = useState(Date.now() < until);
  const enter = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    // Opponent found: the chime and a success buzz, so a player looking away feels it.
    if (visible) celebrate("match");
  }, []);
  const leave = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (!visible) return;
    Animated.spring(enter, {
      toValue: 1,
      useNativeDriver: true,
      speed: 11,
      bounciness: 7,
    }).start();
    const exit = setTimeout(
      () =>
        Animated.timing(leave, {
          toValue: 0,
          duration: 320,
          useNativeDriver: true,
        }).start(() => setVisible(false)),
      Math.max(0, until - Date.now() - 320),
    );
    return () => clearTimeout(exit);
  }, [until]);
  if (!visible) return null;
  const slide = (from: number) => ({
    transform: [
      {
        translateX: enter.interpolate({
          inputRange: [0, 1],
          outputRange: [from, 0],
        }),
      },
    ],
  });
  return (
    <Animated.View
      pointerEvents="none"
      style={[StyleSheet.absoluteFill, s.vsRoot, { opacity: leave }]}
    >
      <LinearGradient
        colors={["#04101ae6", "#081e30f2", "#04101ae6"]}
        start={{ x: 0, y: 0.5 }}
        end={{ x: 1, y: 0.5 }}
        style={StyleSheet.absoluteFill}
      />
      <Text style={s.vsEyebrow}>{title}</Text>
      <View style={s.vsRow}>
        <Animated.View style={[s.vsCard, slide(-260)]}>
          <SeatCard mine seat={me} accent="#24dbb3" />
        </Animated.View>
        <Animated.View
          style={{
            opacity: enter,
            transform: [
              {
                scale: enter.interpolate({
                  inputRange: [0, 1],
                  outputRange: [2.4, 1],
                }),
              },
            ],
          }}
        >
          <Text style={s.vs}>VS</Text>
        </Animated.View>
        <Animated.View style={[s.vsCard, slide(260)]}>
          <SeatCard seat={them} accent="#ff8a5c" />
        </Animated.View>
      </View>
      <Text style={s.vsFormat}>{formatLabel}</Text>
    </Animated.View>
  );
}
function SeatCard({
  seat,
  accent,
  mine,
}: {
  seat: Seat;
  accent: string;
  mine?: boolean;
}) {
  return (
    <View style={{ alignItems: "center", gap: 6 }}>
      <View style={[s.vsAvatar, { borderColor: accent, shadowColor: accent }]}>
        <Avatar id={seat.avatar} size={76} mine={mine} />
      </View>
      <Text style={s.vsName} numberOfLines={1}>
        {seat.name} {seat.country ? flag(seat.country) : ""}
      </Text>
      <Text style={s.vsCaption}>{seat.caption}</Text>
    </View>
  );
}

/** Thirty flecks of colour that fall once. Native-driven, so it costs the JS thread nothing. */
export function Confetti({ play }: { play: boolean }) {
  const pieces = useRef(
    Array.from({ length: 30 }, (_, i) => ({
      x: Math.random(),
      delay: Math.random() * 400,
      spin: (Math.random() - 0.5) * 900,
      drift: (Math.random() - 0.5) * 120,
      color: ["#ffd05b", "#24dbb3", "#ff5f6d", "#4aa8ff", "#b98cff"][i % 5],
      fall: new Animated.Value(0),
    })),
  ).current;
  useEffect(() => {
    if (!play) return;
    const animations = pieces.map((p) =>
      Animated.timing(p.fall, {
        toValue: 1,
        duration: 1800 + Math.random() * 900,
        delay: p.delay,
        easing: Easing.in(Easing.quad),
        useNativeDriver: true,
      }),
    );
    Animated.parallel(animations).start();
    return () => animations.forEach((a) => a.stop());
  }, [play]);
  if (!play) return null;
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {pieces.map((p, i) => (
        <Animated.View
          key={i}
          style={{
            position: "absolute",
            top: -20,
            left: `${p.x * 100}%`,
            width: 8,
            height: 12,
            borderRadius: 2,
            backgroundColor: p.color,
            transform: [
              {
                translateY: p.fall.interpolate({
                  inputRange: [0, 1],
                  outputRange: [0, 520],
                }),
              },
              {
                translateX: p.fall.interpolate({
                  inputRange: [0, 1],
                  outputRange: [0, p.drift],
                }),
              },
              {
                rotate: p.fall.interpolate({
                  inputRange: [0, 1],
                  outputRange: ["0deg", `${p.spin}deg`],
                }),
              },
            ],
            opacity: p.fall.interpolate({
              inputRange: [0, 0.8, 1],
              outputRange: [1, 1, 0],
            }),
          }}
        />
      ))}
    </View>
  );
}

/** The drum roll's final hit (tools/build_sounds.py), when the result card lands. */
const DRUM_ROLL_MS = 1220;
export type ResultView = {
  won: boolean;
  draw?: boolean;
  /** Replaces VICTORY / NO RESULT / DEFEAT when the outcome is not known here. */
  kicker?: string;
  title: string;
  note?: string;
  xp: number;
  trophies?: number;
  /** Coins won, coins given back, and the balance they bring the player to. */
  pot?: number;
  refunded?: number;
  balance?: number;
  crate?: { name: string; tier: string } | null;
};
/**
 * The end of a rack: what was won, in the order it matters (coins, crate, progress), and the
 * one obvious next step. A win gets confetti and a success haptic; a loss gets a quiet card.
 */
export function ResultCard({
  result,
  primary,
  primaryLabel,
  primaryDisabled,
  primaryStays,
  secondaryLabel,
  onSecondary,
  status,
  chat,
  onReveal,
}: {
  result: ResultView;
  primary?: () => void;
  primaryLabel?: string;
  primaryDisabled?: boolean;
  /** The primary button keeps the card up (an online rematch waits for the other player). */
  primaryStays?: boolean;
  secondaryLabel: string;
  onSecondary: () => void;
  status?: string;
  /** Quick chat, for a last word to the other player. */
  chat?: React.ReactNode;
  /** True while a win is still dealing its prizes, so nothing else pops up over them. */
  onReveal?: (busy: boolean) => void;
}) {
  // A decided rack gets a drum roll over the final table, then the card and its sting.
  const suspense = !result.draw && !result.kicker;
  const [shown, setShown] = useState(!suspense);
  const appear = useRef(new Animated.Value(0)).current;
  const leave = useRef(new Animated.Value(0)).current;
  const leaving = useRef(false);
  const mounted = useRef(true);
  // A win deals its prizes one at a time, a tap apiece, then shows them all with the buttons.
  const [step, setStep] = useState(0);
  const rated = useRef(false);
  useEffect(
    () => () => {
      mounted.current = false;
    },
    [],
  );
  useEffect(() => {
    const land = () => {
      setShown(true);
      if (result.won) celebrate("win");
      else if (!result.draw) defeat();
    };
    if (!suspense) return land();
    sfx("drumroll", 0.85);
    const timer = setTimeout(land, DRUM_ROLL_MS);
    return () => clearTimeout(timer);
  }, [result.won]);
  useEffect(() => {
    if (!shown) return;
    const animation = Animated.timing(appear, {
      toValue: 1,
      duration: 220,
      useNativeDriver: true,
    });
    animation.start();
    return () => animation.stop();
  }, [shown, appear]);
  // Leaving (or racking again) fades the card away first, so the next screen follows on.
  // If the card is still here once that has settled (no coins, no connection), it comes back.
  const away = (next: () => void) => () => {
    if (leaving.current) return;
    leaving.current = true;
    Animated.timing(leave, {
      toValue: 1,
      duration: 180,
      easing: Easing.in(Easing.quad),
      useNativeDriver: true,
    }).start(() =>
      Promise.resolve(next())
        .catch(() => {})
        .then(() =>
          setTimeout(() => {
            if (!mounted.current) return;
            leaving.current = false;
            Animated.timing(leave, {
              toValue: 0,
              duration: 180,
              useNativeDriver: true,
            }).start();
          }, 400),
        ),
    );
  };
  const accent = result.won ? "#ffd05b" : result.draw ? "#9fc0d6" : "#7f96a8";
  // The prizes are dealt one by one once the card has landed; the crate drops in.
  const rewards: { key: string; drop?: boolean; node: React.ReactNode }[] = [];
  const gained = result.pot || result.refunded || 0;
  if (result.pot)
    rewards.push({
      key: "coins",
      node: (
        <Reward
          icon={<Image source={icons.coin} style={s.rewardImage} />}
          value={
            <Text style={s.rewardValue}>+{result.pot.toLocaleString()}</Text>
          }
          label="COINS"
        />
      ),
    });
  if (result.refunded)
    rewards.push({
      key: "refund",
      node: (
        <Reward
          icon={<Feather name="rotate-ccw" size={18} color="#9fc0d6" />}
          value={
            <Text style={s.rewardValue}>
              +{result.refunded.toLocaleString()}
            </Text>
          }
          label="REFUNDED"
        />
      ),
    });
  if (result.crate)
    rewards.push({
      key: "crate",
      drop: true,
      node: (
        <Reward
          icon={
            <Pulse>
              <Image
                source={icons.crate[result.crate.tier]}
                style={s.rewardImage}
              />
            </Pulse>
          }
          value={
            <Text style={[s.rewardValue, { fontSize: 14 }]}>
              {result.crate.name}
            </Text>
          }
          label="SEALED"
        />
      ),
    });
  if (result.xp > 0)
    rewards.push({
      key: "xp",
      node: (
        <Reward
          icon={<Feather name="trending-up" size={18} color="#4aa8ff" />}
          value={<Text style={s.rewardValue}>+{result.xp}</Text>}
          label="XP"
        />
      ),
    });
  if (result.trophies)
    rewards.push({
      key: "trophies",
      node: (
        <Reward
          icon={<Feather name="award" size={18} color="#b98cff" />}
          value={
            <Text style={s.rewardValue}>
              {result.trophies > 0 ? "+" : ""}
              {result.trophies}
            </Text>
          }
          label="TROPHIES"
        />
      ),
    });
  const dealing = !!result.won && step < rewards.length;
  useEffect(() => {
    onReveal?.(dealing);
  }, [dealing]);
  useEffect(() => () => onReveal?.(false), []);
  // The store's rating prompt waits for the last prize.
  useEffect(() => {
    if (!shown || !result.won || dealing || rated.current) return;
    rated.current = true;
    void afterWin();
  }, [shown, dealing]);
  if (!shown) return null;
  const next = () => {
    celebrate(step + 1 < rewards.length ? "reward" : "coins");
    setStep(step + 1);
  };
  return (
    <Animated.View
      style={[
        s.resultRoot,
        {
          opacity: Animated.multiply(
            appear,
            leave.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }),
          ),
        },
      ]}
      accessibilityLiveRegion="polite"
    >
      <Confetti play={result.won} />
      {gained > 0 && result.balance !== undefined && (
        <CoinPurse balance={result.balance} change={gained} delay={900} />
      )}
      <Pressable
        disabled={!dealing}
        onPress={next}
        // One button while a prize is on show (read with its prize); afterwards the card's own
        // buttons stay reachable.
        accessible={dealing}
        accessibilityRole={dealing ? "button" : undefined}
        style={s.resultTap}
      >
        <Enter pop={result.won} from={result.won ? 0 : 14} style={s.resultCard}>
          <LinearGradient
            pointerEvents="none"
            colors={[result.won ? "#ffd05b30" : "#ffffff10", "#00000000"]}
            style={StyleSheet.absoluteFill}
          />
          <Enter pop delay={160} from={0}>
            <Text style={[s.resultKicker, { color: accent }]}>
              {result.kicker ??
                (result.won ? "VICTORY" : result.draw ? "NO RESULT" : "DEFEAT")}
            </Text>
          </Enter>
          <Text style={s.resultTitle}>{result.title}</Text>
          {!!result.note && <Text style={s.resultNote}>{result.note}</Text>}
          {dealing ? (
            <>
              <Enter
                key={rewards[step].key}
                pop
                from={0}
                delay={step ? 0 : 280}
              >
                <View style={s.spotlight}>{rewards[step].node}</View>
              </Enter>
              <Pulse>
                <Text style={s.tapHint}>TAP</Text>
              </Pulse>
            </>
          ) : (
            <View style={s.rewardRow}>
              {rewards.map((r, i) => (
                <Enter
                  key={r.key}
                  index={i * 2}
                  delay={280}
                  pop={r.drop}
                  from={r.drop ? -26 : 12}
                >
                  {r.node}
                </Enter>
              ))}
            </View>
          )}
          {!dealing && !!status && <Text style={s.resultStatus}>{status}</Text>}
          {!dealing && (
            <Enter
              delay={360}
              index={rewards.length * 2}
              style={s.resultActions}
            >
              {primary && (
                <Press
                  accessibilityRole="button"
                  accessibilityLabel={primaryLabel}
                  disabled={primaryDisabled}
                  onPress={primaryStays ? primary : away(primary)}
                  style={[s.primary, primaryDisabled && { opacity: 0.5 }]}
                >
                  <Feather name="repeat" size={15} color="#10233a" />
                  <Text style={s.primaryText}>{primaryLabel}</Text>
                </Press>
              )}
              <Press
                accessibilityRole="button"
                accessibilityLabel={secondaryLabel}
                onPress={away(onSecondary)}
                style={s.secondary}
              >
                <Text style={s.secondaryText}>{secondaryLabel}</Text>
              </Press>
              {chat}
            </Enter>
          )}
        </Enter>
      </Pressable>
    </Animated.View>
  );
}
function Reward({
  icon,
  value,
  label,
}: {
  icon: React.ReactNode;
  value: React.ReactNode;
  label: string;
}) {
  return (
    <View style={s.reward}>
      <View style={s.rewardIcon}>{icon}</View>
      {value}
      <Text style={s.rewardLabel}>{label}</Text>
    </View>
  );
}

/**
 * Quick chat: emoji reactions and canned lines, friendly by construction, so there is nothing to
 * moderate. The menu opens in its own layer beside the button, so every option can be tapped
 * wherever the button sits, and a tap anywhere else closes it.
 */
export function EmoteBar({
  emotes,
  emojiFrom = emotes.length,
  onPick,
  drop = "down",
}: {
  emotes: string[];
  /** Where the emoji reactions start in `emotes`. */
  emojiFrom?: number;
  onPick: (i: number) => void;
  /** Which way the menu opens from the button. */
  drop?: "up" | "down";
}) {
  const button = useRef<View>(null);
  const window = useWindowDimensions();
  const [anchor, setAnchor] = useState<{
    x: number;
    y: number;
    w: number;
    h: number;
  } | null>(null);
  const close = () => setAnchor(null);
  const pick = (i: number) => {
    onPick(i);
    close();
  };
  return (
    // Not collapsed, so the button's box exists to be measured on Android too.
    <View ref={button} collapsable={false}>
      <Tap
        accessibilityRole="button"
        accessibilityLabel="Quick chat"
        onPress={() =>
          button.current?.measureInWindow((x, y, w, h) =>
            setAnchor({ x, y, w, h }),
          )
        }
        style={({ pressed }) => [s.chatButton, pressed && { opacity: 0.75 }]}
      >
        <Feather name="message-circle" size={19} color="#f2eedf" />
      </Tap>
      <Modal
        supportedOrientations={["landscape"]}
        transparent
        statusBarTranslucent
        visible={!!anchor}
        animationType="none"
        onRequestClose={close}
      >
        <Pressable
          accessibilityLabel="Close quick chat"
          style={StyleSheet.absoluteFill}
          onPress={close}
        />
        {!!anchor && (
          <Enter
            from={drop === "down" ? -10 : 10}
            duration={200}
            style={[
              s.emoteMenu,
              {
                left: Math.max(8, anchor.x + anchor.w - MENU_WIDTH),
                width: MENU_WIDTH,
              },
              drop === "down"
                ? { top: anchor.y + anchor.h + 6 }
                : { bottom: Math.max(8, window.height - anchor.y + 6) },
            ]}
          >
            {emojiFrom < emotes.length && (
              <View style={s.emojiRow}>
                {emotes.slice(emojiFrom).map((e, k) => (
                  <Tap
                    key={e}
                    accessibilityRole="button"
                    accessibilityLabel={`Send ${e}`}
                    onPress={() => pick(emojiFrom + k)}
                    style={({ pressed }) => [
                      s.emoji,
                      pressed && { opacity: 0.6 },
                    ]}
                  >
                    <Text style={s.emojiText}>{e}</Text>
                  </Tap>
                ))}
              </View>
            )}
            <View style={s.emoteGrid}>
              {emotes.slice(0, emojiFrom).map((e, i) => (
                <Tap
                  key={e}
                  accessibilityRole="button"
                  accessibilityLabel={`Say ${e}`}
                  onPress={() => pick(i)}
                  style={({ pressed }) => [
                    s.emote,
                    pressed && { opacity: 0.7 },
                  ]}
                >
                  <Text style={s.emoteText}>{e}</Text>
                </Tap>
              ))}
            </View>
          </Enter>
        )}
      </Modal>
    </View>
  );
}
/**
 * Quick chat with the computer, as with a house player online: the player's line pops up, and
 * the rival remarks on a run of pots, on its own foul and at the end of the rack, or answers now
 * and then. Nothing here reaches the match record.
 */
export function useRivalChat(active: boolean) {
  const [bubble, setBubble] = useState<{
    mine: boolean;
    text: string;
    at: number;
  } | null>(null);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const lastLine = useRef(0);
  const shooter = useRef<number | null>(null);
  const rival = (id: number, ms: number) =>
    timers.current.push(
      setTimeout(() => {
        if (Date.now() - lastLine.current < 6000) return;
        lastLine.current = Date.now();
        setBubble({ mine: false, text: CHAT[id], at: Date.now() });
      }, ms),
    );
  useEffect(() => () => timers.current.forEach(clearTimeout), []);
  const running = session.running && !session.replaying,
    finished = session.progress.finished;
  useEffect(() => {
    if (!active) return;
    if (running) {
      shooter.current = session.progress.turn;
      return;
    }
    const who = shooter.current,
      p = session.progress;
    shooter.current = null;
    if (
      who === 0 &&
      p.shotPots.length >= 2 &&
      Math.random() < RIVAL_CHAT.goodShot
    )
      rival(GOOD_SHOT, 1200);
    if (who === 1 && (p.scratch || !!p.foul) && Math.random() < RIVAL_CHAT.oops)
      rival(OOPS, 900);
  }, [active, running]);
  useEffect(() => {
    if (active && finished && Math.random() < RIVAL_CHAT.goodGame)
      rival(GOOD_GAME, 2500);
  }, [active, finished]);
  return {
    bubble,
    say(id: number) {
      setBubble({ mine: true, text: CHAT[id], at: Date.now() });
      const [low, high] = RIVAL_CHAT.replyMs;
      if (Math.random() < RIVAL_CHAT.reply)
        rival(rivalReply(id), low + Math.random() * (high - low));
    },
  };
}
/** A speech bubble that pops in under a player card and fades after a few seconds. */
export function EmoteBubble({
  text,
  at,
  side,
}: {
  text: string;
  at: number;
  side: "left" | "right";
}) {
  const fade = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    fade.setValue(0);
    const a = Animated.sequence([
      Animated.spring(fade, {
        toValue: 1,
        useNativeDriver: true,
        speed: 18,
        bounciness: 10,
      }),
      Animated.delay(2400),
      Animated.timing(fade, {
        toValue: 0,
        duration: 300,
        useNativeDriver: true,
      }),
    ]);
    a.start();
    return () => a.stop();
  }, [at]);
  return (
    <Animated.View
      pointerEvents="none"
      style={[
        s.bubble,
        side === "left" ? { left: 64 } : { right: 64 },
        {
          opacity: fade,
          transform: [
            {
              scale: fade.interpolate({
                inputRange: [0, 1],
                outputRange: [0.6, 1],
              }),
            },
          ],
        },
      ]}
    >
      <Text style={[s.bubbleText, !/[a-z]/i.test(text) && { fontSize: 26 }]}>
        {text}
      </Text>
    </Animated.View>
  );
}
/** The opponent dropped: a countdown to the forfeit, so the wait has an end. */
export function AwayBanner({ until, name }: { until: number; name: string }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, []);
  const left = Math.max(0, Math.ceil((until - now) / 1000));
  return (
    <View style={s.away} accessibilityLiveRegion="polite">
      <Feather name="wifi-off" size={14} color="#ffb82e" />
      <Text style={s.awayText}>
        {name} lost connection · {left}s to return or forfeit
      </Text>
    </View>
  );
}

/** Whose network is in trouble (this phone's or the opponent's), so nobody blames the game. */
export function NetBanner({ text, down }: { text: string; down: boolean }) {
  return (
    <View style={s.away} accessibilityLiveRegion="polite">
      <Feather name={down ? "wifi-off" : "wifi"} size={14} color="#ffb82e" />
      <Text style={s.awayText}>{text}</Text>
    </View>
  );
}

/** Inner width 226 after padding and border: four emoji (4 × 53 + 3 gaps) or two lines a row. */
const MENU_WIDTH = 244;
const s = StyleSheet.create({
  vsRoot: { alignItems: "center", justifyContent: "center", zIndex: 40 },
  vsEyebrow: {
    color: "#ffd05b",
    fontSize: 12,
    fontWeight: "900",
    letterSpacing: 3,
    marginBottom: 14,
  },
  vsRow: { flexDirection: "row", alignItems: "center", gap: 34 },
  vsCard: { width: 200, alignItems: "center" },
  vsAvatar: {
    width: 84,
    height: 84,
    borderRadius: 42,
    borderWidth: 3,
    alignItems: "center",
    justifyContent: "center",
    shadowOpacity: 0.8,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 0 },
  },
  vsName: {
    color: "#fffdf3",
    fontSize: 18,
    fontWeight: "900",
    maxWidth: 200,
  },
  vsCaption: { color: "#a9c4d6", fontSize: 11, fontWeight: "700" },
  vs: {
    color: "#fffdf3",
    fontSize: 44,
    fontWeight: "900",
    fontStyle: "italic",
    letterSpacing: 2,
    textShadowColor: "#ffd05b",
    textShadowRadius: 18,
  },
  vsFormat: {
    color: "#24dbb3",
    fontSize: 13,
    fontWeight: "800",
    marginTop: 18,
    letterSpacing: 1,
  },
  resultRoot: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: "#02070dbb",
    alignItems: "center",
    justifyContent: "center",
    zIndex: 30,
  },
  resultCard: {
    width: 520,
    maxWidth: "92%",
    padding: 20,
    gap: 8,
    alignItems: "center",
    borderRadius: 22,
    borderWidth: 1,
    borderColor: "#ffffff26",
    backgroundColor: "#061523f5",
    overflow: "hidden",
  },
  resultKicker: { fontSize: 13, fontWeight: "900", letterSpacing: 4 },
  resultTitle: { color: "#fffdf3", fontSize: 26, fontWeight: "900" },
  resultNote: {
    color: "#a9c4d6",
    fontSize: 12,
    textAlign: "center",
    lineHeight: 17,
  },
  rewardRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "center",
    gap: 10,
    marginVertical: 6,
  },
  reward: {
    minWidth: 84,
    alignItems: "center",
    gap: 3,
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "#ffffff1c",
    backgroundColor: "#0a1f2edd",
  },
  rewardIcon: { height: 36, justifyContent: "center" },
  resultTap: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: "center",
    justifyContent: "center",
  },
  // One prize at a time, large; its layout box grows to match so nothing overlaps.
  spotlight: { marginVertical: 30, transform: [{ scale: 1.8 }] },
  tapHint: {
    color: "#ffd05b",
    fontSize: 11,
    fontWeight: "900",
    letterSpacing: 3,
    marginBottom: 4,
  },
  rewardImage: { width: 38, height: 38 },
  rewardValue: { color: "#fffdf3", fontSize: 18, fontWeight: "900" },
  rewardLabel: {
    color: "#8fa8bb",
    fontSize: 9,
    fontWeight: "800",
    letterSpacing: 1.2,
  },
  coin: { color: "#ffd05b", fontSize: 18 },
  resultStatus: { color: "#24dbb3", fontSize: 12, fontWeight: "700" },
  resultActions: { flexDirection: "row", gap: 10, marginTop: 4 },
  primary: {
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 20,
    borderRadius: 12,
    backgroundColor: "#eac183",
    borderWidth: 1,
    borderColor: "#ffd9a5",
  },
  primaryText: { color: "#10233a", fontSize: 13, fontWeight: "900" },
  secondary: {
    minHeight: 44,
    justifyContent: "center",
    paddingHorizontal: 20,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#ffffff30",
    backgroundColor: "#0a1f2edd",
  },
  secondaryText: { color: "#e6f0f7", fontSize: 13, fontWeight: "800" },
  emoteMenu: {
    position: "absolute",
    gap: 8,
    padding: 8,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "#ffffff22",
    backgroundColor: "#061523f2",
  },
  emojiRow: { flexDirection: "row", flexWrap: "wrap", gap: 4 },
  emoji: {
    width: 53,
    height: 42,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 10,
    backgroundColor: "#0d2536",
  },
  emojiText: { fontSize: 23 },
  emoteGrid: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  emote: {
    width: 109,
    paddingVertical: 9,
    paddingHorizontal: 10,
    borderRadius: 10,
    backgroundColor: "#0d2536",
  },
  emoteText: { color: "#eef5fb", fontSize: 12, fontWeight: "700" },
  chatButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: "#568296",
    backgroundColor: "#153b50",
  },
  bubble: {
    position: "absolute",
    top: 58,
    paddingVertical: 7,
    paddingHorizontal: 12,
    borderRadius: 14,
    backgroundColor: "#fffdf3",
    // Above the result card, so the last word of a match is still read.
    zIndex: 35,
  },
  bubbleText: { color: "#10233a", fontSize: 13, fontWeight: "800" },
  away: {
    position: "absolute",
    top: 64,
    alignSelf: "center",
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    paddingVertical: 7,
    paddingHorizontal: 14,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "#ffb82e66",
    backgroundColor: "#2a1d06ee",
    zIndex: 22,
  },
  awayText: { color: "#ffe2a3", fontSize: 12, fontWeight: "700" },
});

const STEPS: { text: string; at: "centre" | "left" | "right" }[] = [
  { text: "Drag the cue to aim, or tap the cloth.", at: "centre" },
  { text: "Pull the power bar down, let go to shoot.", at: "left" },
  {
    text: "Tap SPIN for draw, follow or side. Drag AIM to fine-tune.",
    at: "right",
  },
];
/**
 * Three taps of coaching on a player's first table, then never again. The flag is per device
 * and best-effort: if storage fails, the worst case is seeing the tips twice.
 */
export function Tutorial({ active }: { active: boolean }) {
  const [step, setStep] = useState<number | null>(null);
  useEffect(() => {
    if (!active) return;
    let alive = true;
    void import("@react-native-async-storage/async-storage")
      .then(({ default: storage }) => storage.getItem("cuemaster.tutorial"))
      .then((seen) => alive && !seen && setStep(0))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [active]);
  if (step === null || !active) return null;
  const current = STEPS[step];
  const finish = () => {
    setStep(null);
    void import("@react-native-async-storage/async-storage")
      .then(({ default: storage }) =>
        storage.setItem("cuemaster.tutorial", "1"),
      )
      .catch(() => {});
  };
  return (
    <Tap
      accessibilityRole="button"
      accessibilityLabel={`${current.text} Tap to continue.`}
      onPress={() => (step + 1 < STEPS.length ? setStep(step + 1) : finish())}
      style={[StyleSheet.absoluteFill, t.root]}
    >
      <Enter
        key={step}
        style={[
          t.tip,
          current.at === "left"
            ? { left: 84, top: "38%" }
            : current.at === "right"
              ? { right: 96, top: "30%" }
              : { alignSelf: "center", top: "44%" },
        ]}
      >
        <Feather
          name={
            current.at === "left"
              ? "arrow-left"
              : current.at === "right"
                ? "arrow-right"
                : "move"
          }
          size={20}
          color="#ffd05b"
        />
        <Text style={t.text}>{current.text}</Text>
        <Text style={t.step}>
          {step + 1}/{STEPS.length} ·{" "}
          {step + 1 < STEPS.length ? "TAP" : "GOT IT"}
        </Text>
      </Enter>
    </Tap>
  );
}
const t = StyleSheet.create({
  root: { backgroundColor: "#02070d73", zIndex: 35 },
  tip: {
    position: "absolute",
    maxWidth: 280,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    padding: 14,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "#ffd05b88",
    backgroundColor: "#061523f2",
  },
  text: { color: "#fffdf3", fontSize: 14, fontWeight: "800", flexShrink: 1 },
  step: { color: "#ffd05b", fontSize: 10, fontWeight: "900", letterSpacing: 1 },
});
