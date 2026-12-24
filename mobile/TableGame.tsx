import { clockUrgent } from "./src/game/shotClock";
import { cueById } from "./src/game/cues";
import { localWinner, eightBallNote } from "./src/game/localMatch";
import React, {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  StyleSheet,
  Animated,
  Easing,
  Text,
  View,
  PanResponder,
  useWindowDimensions,
  Platform,
  Modal,
  ScrollView,
  FlatList,
  AppState,
  BackHandler,
  Share,
  TextInput,
  LayoutChangeEvent,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { LinearGradient } from "expo-linear-gradient";
import Feather from "@expo/vector-icons/Feather";
import { StatusBar } from "expo-status-bar";
import * as Haptics from "expo-haptics";
import { createAudioPlayer, setAudioModeAsync } from "expo-audio";
import {
  tableHost,
  tableHud,
  useTableHost,
  stageHeight,
} from "./src/render/TableHost";
import CompatibilityTable from "./src/render/CompatibilityTable";
import { session, skins, encodeReplay } from "./src/game/session";
import { coinsShort, flag, type Player } from "./src/app/api";
import { Avatar as Look } from "./src/app/avatar";
import { Press, Enter, Tap } from "./src/app/motion";
import { afterMatch, prepareInterstitial } from "./src/app/ads";
import { newCallouts, type Callout } from "./src/app/callouts";
import { warn, yourTurn, youBreak } from "./src/app/feedback";
import { online } from "./src/game/online";
import { strokePower } from "./src/game/stroke";
import { setDirectCue } from "./src/app/cueControl";
import { setSound } from "./src/app/sound";
import {
  VsIntro,
  ResultCard,
  ResultView,
  EmoteBar,
  EmoteBubble,
  useRivalChat,
  AwayBanner,
  NetBanner,
  Tutorial,
} from "./src/app/MatchOverlays";
/** A finished competitive rack, as the server settled it. */
export type MatchResult = ResultView;
import { groupOf } from "./src/game/progress";
import { CHAT, EMOTES } from "./src/game/chat";
import { ballColors } from "./src/render/textures";
const C = {
  bg: "#081e30",
  panel: "#153b50",
  ink: "#f2eedf",
  muted: "#c5dfeb",
  gold: "#ffd05b",
  line: "#568296",
};
function Button({
  label,
  onPress,
  children,
  active = false,
  disabled = false,
}: {
  label: string;
  onPress: () => void;
  children?: React.ReactNode;
  active?: boolean;
  disabled?: boolean;
}) {
  return (
    <Press
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      disabled={disabled}
      style={[s.button, active && s.selected, disabled && { opacity: 0.35 }]}
    >
      {children || <Text style={s.buttonText}>{label}</Text>}
    </Press>
  );
}
function Power({ compact = false }: { compact?: boolean }) {
  const travel = compact ? 100 : 145;
  const [power, setPower] = useState(0);
  const start = React.useRef(0);
  const gestureTurn = React.useRef(0);
  // Every finger on the screen reports to the bar once it holds the gesture; only the one that
  // took it pulls and shoots. A resting second thumb used to read as full power.
  const finger = React.useRef<number | string | null>(null);
  const release = () => {
    if (finger.current === null) return;
    finger.current = null;
    if (session.power > 0.025 && gestureTurn.current === session.turnSerial)
      session.shoot();
    session.power = 0;
    setPower(0);
  };
  const responder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () =>
          !session.running &&
          !session.cpuTurn &&
          !session.placement &&
          !session.progress.finished &&
          !session.progress.breakChoice,
        onPanResponderGrant: (e) => {
          finger.current = e.nativeEvent.identifier;
          start.current = e.nativeEvent.pageY;
          gestureTurn.current = session.turnSerial;
          session.power = 0;
          setPower(0);
        },
        onPanResponderMove: (e) => {
          // The pulling finger has lifted (and shot); another finger still down moves nothing.
          if (finger.current === null) return;
          const { touches } = e.nativeEvent;
          const t =
            touches.find((x) => x.identifier === finger.current) ||
            (touches.length <= 1 ? e.nativeEvent : null);
          if (!t) return;
          const p = Math.max(
            0,
            Math.min(1, (t.pageY - start.current) / travel),
          );
          session.power = strokePower(p, session.drill === "lucky");
          setPower(p);
        },
        // The pulling finger lifting is the shot, even while another finger stays down.
        onPanResponderEnd: (e) => {
          if (
            e.nativeEvent.changedTouches.some(
              (x) => x.identifier === finger.current,
            )
          )
            release();
        },
        onPanResponderRelease: release,
        onPanResponderTerminate: () => {
          finger.current = null;
          session.power = 0;
          setPower(0);
        },
      }),
    [travel],
  );
  const pull = power;
  const pulling = pull > 0.02;
  const disabled =
    session.running || session.cpuTurn || session.progress.finished;
  return (
    <View style={s.powerColumn}>
      <View
        accessibilityLabel="Pull down and release to shoot"
        accessibilityValue={{ now: Math.round(pull * 100), min: 0, max: 100 }}
        hitSlop={22}
        {...responder.panHandlers}
        style={[
          s.powerTrack,
          { height: travel + 30 },
          disabled && { opacity: 0.3 },
        ]}
      >
        {/* The bright fill is the power; the cue inside slides back as it is pulled, the
            way the big pool games draw it, so the control explains itself. */}
        <View style={[s.powerFillClip, { height: `${pull * 100}%` }]}>
          <LinearGradient
            colors={["#24dbb3", "#ffd05b", "#ff694c"]}
            locations={[0, 0.55, 1]}
            style={{ width: "100%", height: travel + 30 }}
          />
        </View>
        {[1, 2, 3].map((n) => (
          <View
            key={n}
            style={[s.powerTick, { top: ((travel + 30) * n) / 4 }]}
          />
        ))}
        <View
          pointerEvents="none"
          style={[s.powerCue, { height: travel + 30, top: 6 + pull * travel }]}
        >
          <View style={s.powerTip} />
          <View style={s.powerFerrule} />
          <LinearGradient
            colors={["#f3dcae", "#c99a5b"]}
            start={{ x: 0, y: 0.5 }}
            end={{ x: 1, y: 0.5 }}
            style={{ width: 10, flex: 1 }}
          />
          <LinearGradient
            colors={["#5b3320", "#2b160c"]}
            start={{ x: 0, y: 0.5 }}
            end={{ x: 1, y: 0.5 }}
            style={{ width: 12, height: 26, borderRadius: 3 }}
          />
        </View>
      </View>
      {pulling ? (
        <Text style={s.powerValue}>{Math.round(pull * 100)}%</Text>
      ) : (
        <Text style={s.controlCaption}>POWER</Text>
      )}
    </View>
  );
}
function Spin({
  size = 42,
  editable = false,
  onRelease,
}: {
  size?: number;
  editable?: boolean;
  onRelease?: () => void;
}) {
  const [, refresh] = useState(0);
  const update = (x: number, y: number) => {
    if (session.cpuTurn) return;
    let a = (x - size / 2) / (size * 0.35),
      b = -(y - size / 2) / (size * 0.35),
      n = Math.hypot(a, b);
    if (n > 1) {
      a /= n;
      b /= n;
    }
    session.side = a;
    session.top = b;
    refresh((v) => v + 1);
  };
  return (
    <View
      accessibilityLabel="Cue ball spin picker"
      onStartShouldSetResponder={() => editable}
      onMoveShouldSetResponder={() => editable}
      onResponderGrant={(e) =>
        update(e.nativeEvent.locationX, e.nativeEvent.locationY)
      }
      onResponderRelease={() => {
        session.notify();
        onRelease?.();
      }}
      onResponderMove={(e) =>
        update(e.nativeEvent.locationX, e.nativeEvent.locationY)
      }
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: "#e8e7d9",
        borderWidth: 2,
        borderColor: "#9caa9c",
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <View
        pointerEvents="none"
        style={{
          position: "absolute",
          width: size * 0.7,
          height: size * 0.7,
          borderRadius: size,
          borderWidth: 1,
          borderColor: "#b6c0af",
          borderStyle: "dashed",
        }}
      />
      <View
        pointerEvents="none"
        style={{
          width: 1,
          height: size * 0.85,
          backgroundColor: "#bcc3b5",
          position: "absolute",
        }}
      />
      <View
        pointerEvents="none"
        style={{
          height: 1,
          width: size * 0.85,
          backgroundColor: "#bcc3b5",
          position: "absolute",
        }}
      />
      <View
        pointerEvents="none"
        style={{
          position: "absolute",
          width: size * 0.13,
          height: size * 0.13,
          borderRadius: size,
          borderWidth: 2,
          borderColor: "#fcf2dd",
          backgroundColor: "#b08c55",
          left: size / 2 + session.side * size * 0.35 - size * 0.065 - 2,
          top: size / 2 - session.top * size * 0.35 - size * 0.065 - 2,
        }}
      />
    </View>
  );
}
/**
 * Fine aim as a ribbed wheel on the right rail, always in reach: drag it up or down for
 * hair-line corrections. The ribs move with the finger, so it feels like turning a dial.
 */
function FineAim() {
  const start = React.useRef(0);
  const [offset, setOffset] = useState(0);
  const pan = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () =>
          !session.running &&
          !session.cpuTurn &&
          !session.placement &&
          !session.progress.finished &&
          !session.progress.breakChoice,
        onPanResponderGrant: () => {
          start.current = session.angle;
        },
        onPanResponderMove: (_, g) => {
          if (
            session.cpuTurn ||
            session.running ||
            session.placement ||
            session.progress.finished ||
            session.progress.breakChoice
          )
            return;
          session.aim(start.current - g.dy * 0.0011);
          setOffset(g.dy);
        },
      }),
    [],
  );
  const spacing = 9;
  return (
    <View
      {...pan.panHandlers}
      accessibilityLabel="Drag up or down to fine tune aim"
      hitSlop={14}
      style={s.wheel}
    >
      <LinearGradient
        pointerEvents="none"
        colors={["#00000099", "#ffffff14", "#00000099"]}
        style={StyleSheet.absoluteFill}
      />
      {Array.from({ length: 16 }, (_, i) => (
        <View
          key={i}
          pointerEvents="none"
          style={[
            s.wheelRib,
            {
              top:
                ((((i * spacing + offset) % (16 * spacing)) + 16 * spacing) %
                  (16 * spacing)) -
                4,
            },
          ]}
        />
      ))}
    </View>
  );
}
function Audio() {
  useEffect(() => {
    // Let a second collision ring over the first. Reuse native voices on the break.
    const pool = (source: number, count: number) => {
      const voices: ReturnType<typeof createAudioPlayer>[] = [];
      try {
        for (let i = 0; i < count; i++) voices.push(createAudioPlayer(source));
      } catch {}
      return { voices, next: 0, last: -Infinity };
    };
    const players = {
      ball: pool(require("./assets/audio/ball.wav"), 3),
      rail: pool(require("./assets/audio/rail.wav"), 2),
      cue: pool(require("./assets/audio/cue.wav"), 1),
      pocket: pool(require("./assets/audio/pocket.wav"), 2),
    };
    let active = true;
    setAudioModeAsync({ playsInSilentMode: false }).catch(() => {});

    session.onEvent = (e) => {
      if (!session.sound) return;
      const bank = players[e.type as keyof typeof players];
      if (!bank) return;
      if (
        (e.type === "ball" || e.type === "rail") &&
        Math.abs(e.time - bank.last) < 0.012
      )
        return;
      bank.last = e.time;
      const p = bank.voices[bank.next++ % bank.voices.length];
      if (p) {
        const impact = Math.sqrt(Math.max(0, e.speed) / 6);
        p.volume = Math.min(
          0.83,
          (e.type === "pocket" ? 0.36 : 0.065) +
            impact * (e.type === "rail" ? 0.44 : 0.66),
        );
        p.seekTo(0)
          .then(() => {
            if (active && session.sound) p.play();
          })
          .catch(() => {});
      }
      if (Platform.OS !== "web" && (e.type === "cue" || e.type === "pocket"))
        Haptics.impactAsync(
          e.type === "cue"
            ? Haptics.ImpactFeedbackStyle.Medium
            : Haptics.ImpactFeedbackStyle.Light,
        ).catch(() => {});
    };
    const sub = AppState.addEventListener("change", () => {
      session.accumulator = 0;
    });
    return () => {
      session.onEvent = null;
      sub.remove();
      active = false;
      Object.values(players).forEach((bank) =>
        bank.voices.forEach((p) => p.remove()),
      );
    };
  }, []);
  return null;
}
type TableProps = {
  onExit?: () => void;
  competitive?: boolean;
  exitBusy?: boolean;
  exitError?: string;
  playerName?: string;
  playerAvatar?: number;
  playerCountry?: string;
  playerLevel?: number;
  playerStats?: Player["stats"];
  modeLabel?: string;
  allowedSkins?: number[];
  /** An online match: the opponent, the clock and the result come from the server. */
  online?: boolean;
  /** A settled house-rival or pass-and-play rack. */
  result?: MatchResult | null;
  onPlayAgain?: () => void;
  /** The player has bought something, so no interstitial follows the match. */
  adFree?: boolean;
  /** A win is dealing its prizes one at a time on the result card. */
  onReveal?: (busy: boolean) => void;
};
export default function TableGame(props: TableProps) {
  return <Game {...props} />;
}
function Avatar({
  opponent = false,
  variant = 0,
  onPress,
}: {
  opponent?: boolean;
  variant?: number;
  onPress?: () => void;
}) {
  return (
    <Tap
      accessibilityRole={onPress ? "button" : undefined}
      accessibilityLabel={opponent ? "Opponent stats" : "Your stats"}
      hitSlop={6}
      onPress={onPress}
      style={[
        s.avatar,
        {
          borderColor: opponent ? "#8e918e" : "#9aae9e",
          backgroundColor: opponent ? "#353454" : "#24473f",
        },
      ]}
    >
      <Look id={variant} size={34} mine={!opponent} />
    </Tap>
  );
}
function BallBadge({
  id,
  potted = false,
  recent = false,
}: {
  id: number;
  potted?: boolean;
  recent?: boolean;
}) {
  const scale = React.useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (recent)
      Animated.sequence([
        Animated.timing(scale, {
          toValue: 1.3,
          duration: 160,
          useNativeDriver: true,
        }),
        Animated.timing(scale, {
          toValue: 1,
          duration: 230,
          useNativeDriver: true,
        }),
      ]).start();
  }, [recent, scale]);
  return (
    <Animated.View
      accessibilityLabel={`${id} ${id > 8 ? "striped" : "solid"} ball${potted ? ", potted" : ""}`}
      style={[
        s.ballBadge,
        {
          backgroundColor: id > 8 ? "#f3eee3" : ballColors[id],
          opacity: potted ? 0.32 : 1,
          transform: [{ scale }],
          borderColor: recent ? "#ffe2a3" : "#c1cbd0",
        },
      ]}
    >
      {id > 8 && (
        <View style={[s.ballStripe, { backgroundColor: ballColors[id] }]} />
      )}
      <LinearGradient
        style={StyleSheet.absoluteFill}
        start={{ x: 0.24, y: 0 }}
        end={{ x: 0.7, y: 1 }}
        colors={["#ffffff69", "#ffffff00", "#040a1899"]}
        locations={[0, 0.4, 1]}
      />
      <View
        style={{
          position: "absolute",
          top: 1,
          left: 4,
          width: 5,
          height: 2,
          borderRadius: 3,
          backgroundColor: "#ffffffcc",
          transform: [{ rotate: "-18deg" }],
        }}
      />
      <Text
        allowFontScaling={false}
        style={[s.ballDigit, id > 9 && s.ballDigits]}
      >
        {id}
      </Text>
      {potted && <View style={s.potSlash} />}
    </Animated.View>
  );
}
function ReturnedBall({ id, recent }: { id: number; recent: boolean }) {
  const travel = useRef(new Animated.Value(recent ? 0 : 1)).current;
  useEffect(() => {
    if (!recent) {
      travel.setValue(1);
      return;
    }
    const roll = Animated.sequence([
      Animated.delay(195),
      Animated.spring(travel, {
        toValue: 1,
        stiffness: 205,
        damping: 18,
        mass: 0.85,
        useNativeDriver: true,
      }),
    ]);
    roll.start();
    return () => roll.stop();
  }, [travel, recent]);
  return (
    <Animated.View
      style={{
        opacity: travel,
        transform: [
          {
            translateX: travel.interpolate({
              inputRange: [0, 1],
              outputRange: [31, 0],
            }),
          },
          {
            rotate: travel.interpolate({
              inputRange: [0, 1],
              outputRange: ["150deg", "0deg"],
            }),
          },
        ],
      }}
    >
      <View
        style={{
          borderRadius: 12,
          padding: 1,
          backgroundColor: recent ? "#efb752" : "#07121d",
          boxShadow: recent ? "0 0 6px #f7b74188" : "0 1px 1px #00000088",
        }}
      >
        <BallBadge id={id} />
      </View>
    </Animated.View>
  );
}
function BallReturn({ narrow }: { narrow: boolean }) {
  const balls = session.progress.returned;
  const total = session.world.balls.filter((b) => b.id !== 0).length;
  if (!balls.length) return null;
  return (
    <LinearGradient
      colors={["#506471", "#152736", "#061420", "#253b4a"]}
      locations={[0, 0.12, 0.72, 1]}
      style={s.returnRail}
    >
      <Text allowFontScaling={false} style={s.returnCount}>
        {balls.length}
        <Text style={{ color: "#86a5b6" }}>/{total}</Text>
      </Text>
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: narrow ? 0 : 2,
        }}
      >
        {balls.map((id) => (
          <ReturnedBall
            key={id}
            id={id}
            recent={session.progress.shotPots.includes(id)}
          />
        ))}
      </View>
    </LinearGradient>
  );
}
function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <View style={s.stat}>
      <Text
        style={[
          s.statValue,
          {
            color:
              label === "WON"
                ? "#46f3c6"
                : label === "LOST"
                  ? "#ff9c8e"
                  : "#ffe19c",
          },
        ]}
      >
        {value}
      </Text>
      <Text style={s.statLabel}>{label}</Text>
    </View>
  );
}
function StatsSheet({
  name,
  avatar,
  stats = { finishes: 0, shots: 0 },
}: {
  name: string;
  avatar: number;
  stats?: Player["stats"];
}) {
  const wins =
      (stats.cpuWins || 0) + (stats.localWins || 0) + (stats.onlineWins || 0),
    losses =
      (stats.cpuLosses || 0) +
      (stats.localLosses || 0) +
      (stats.onlineLosses || 0),
    played = wins + losses,
    streak = stats.cpuStreak || 0;
  return (
    <>
      <View style={s.statHead}>
        <Avatar variant={avatar} />
        <View>
          <Text style={s.panelTitle}>{name}</Text>
          <Text style={s.description}>
            {streak > 0
              ? `On a ${streak}-match winning streak`
              : streak < 0
                ? `${-streak} ${-streak === 1 ? "loss" : "losses"} in a row`
                : "No active streak"}
          </Text>
        </View>
      </View>
      <View style={{ marginTop: 14, gap: 7 }}>
        <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
          <Text style={{ color: "#49f4cb", fontWeight: "800" }}>
            {wins} wins
          </Text>
          <Text style={{ color: "#ff998a", fontWeight: "800" }}>
            {losses} losses
          </Text>
        </View>
        <View
          style={{
            height: 9,
            flexDirection: "row",
            overflow: "hidden",
            borderRadius: 5,
            backgroundColor: "#051b2c",
          }}
        >
          {played > 0 && (
            <>
              <LinearGradient
                colors={["#18ae99", "#54ffcc"]}
                style={{ flex: wins }}
              />
              <LinearGradient
                colors={["#ff926f", "#f84e6f"]}
                style={{ flex: losses }}
              />
            </>
          )}
        </View>
      </View>
      <View style={s.statGrid}>
        <Stat
          label="COINS WON"
          value={(stats.coinsWon || 0).toLocaleString()}
        />
        <Stat label="MATCHES" value={played} />
        <Stat label="WON" value={wins} />
        <Stat label="LOST" value={losses} />
        <Stat
          label="WIN RATE"
          value={played ? `${Math.round((wins / played) * 100)}%` : "–"}
        />
        <Stat label="BEST STREAK" value={stats.bestStreak || 0} />
        <Stat label="WORST STREAK" value={-(stats.worstStreak || 0)} />
      </View>
    </>
  );
}
const FOULS: Record<string, string> = {
  "No object-ball contact": "NO CONTACT",
  "Wrong ball contacted first": "WRONG BALL FIRST",
  "No rail after contact": "NO RAIL",
  "8 ball in the wrong pocket": "WRONG POCKET",
  "8 ball not banked": "NOT BANKED",
};
const foulShort = (foul: string) =>
  foul ? FOULS[foul] || foul.toUpperCase() : "SCRATCH";
function groupText(player: number) {
  const group = session.progress.groups[player];
  if (!group) return "OPEN TABLE";
  const left = session.world.balls.filter(
    (b) => groupOf(b.id) === group && !b.pocketed,
  ).length;
  return `${group.toUpperCase()} · ${left ? `${left} LEFT` : "ON THE 8"}`;
}
function PlayerBalls({
  player,
  compact = false,
}: {
  player: number;
  compact?: boolean;
}) {
  const group = session.progress.groups[player];
  const balls = session.world.balls
    .filter((b) => groupOf(b.id) === group && group !== null)
    .sort((a, b) => a.id - b.id);
  const left = balls.filter((b) => !b.pocketed).length;
  return (
    <View style={{ gap: 4, alignItems: player ? "flex-end" : "flex-start" }}>
      {!compact && <Text style={s.groupLabel}>{groupText(player)}</Text>}
      <View style={s.ballRow}>
        {group && left === 0 ? (
          <Text
            style={{
              color: "#fff1b6",
              fontSize: 11,
              fontWeight: "800",
              letterSpacing: 1,
            }}
          >
            ON THE
          </Text>
        ) : group ? (
          balls.map((b) => (
            <BallBadge
              key={b.id}
              id={b.id}
              potted={b.pocketed}
              recent={session.progress.shotPots.includes(b.id)}
            />
          ))
        ) : (
          Array.from({ length: 7 }, (_, i) => (
            <View key={i} style={s.emptyBall} />
          ))
        )}
        {group && left === 0 && (
          <BallBadge
            id={8}
            potted={session.world.balls.find((b) => b.id === 8)?.pocketed}
          />
        )}
      </View>
    </View>
  );
}
/** Countdown sound, haptic and pulse for the active player's clock. */
function useClockAlerts(player: number, seconds: number, urgent: boolean) {
  const pulse = React.useRef(new Animated.Value(1)).current;
  const tick = React.useRef<ReturnType<typeof createAudioPlayer> | null>(null);
  useEffect(() => {
    tick.current = createAudioPlayer(require("./assets/audio/countdown.wav"));
    tick.current.volume = 0.4;
    return () => {
      tick.current?.remove();
      tick.current = null;
    };
  }, []);
  useEffect(() => {
    if (!urgent || seconds <= 0 || AppState.currentState !== "active") return;
    if (Platform.OS === "web" && document.visibilityState !== "visible") return;
    const sound = tick.current;
    if (session.sound && sound)
      sound
        .seekTo(0)
        .then(() => {
          if (
            tick.current === sound &&
            session.sound &&
            !session.running &&
            !session.progress.finished &&
            !session.progress.breakChoice &&
            session.progress.turn === player
          )
            sound.play();
        })
        .catch(() => {});
    if (Platform.OS !== "web")
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    const animation = Animated.sequence([
      Animated.timing(pulse, {
        toValue: 1.12,
        duration: 120,
        useNativeDriver: true,
      }),
      Animated.timing(pulse, {
        toValue: 1,
        duration: 260,
        useNativeDriver: true,
      }),
    ]);
    animation.start();
    return () => {
      animation.stop();
      pulse.setValue(1);
    };
  }, [seconds, urgent, pulse, player]);
  return pulse;
}
const RING = 46,
  RING_WIDTH = 3;
/** A 180° arc piece: the top and right borders of a circle, rotated so it spans 0°..180°. */
function Arc({
  color,
  rotate,
  opacity,
}: {
  color: string;
  rotate: Animated.AnimatedInterpolation<string>;
  opacity?: Animated.AnimatedInterpolation<number>;
}) {
  return (
    <Animated.View
      style={{
        width: RING,
        height: RING,
        borderRadius: RING / 2,
        borderWidth: RING_WIDTH,
        borderTopColor: color,
        borderRightColor: color,
        borderBottomColor: "transparent",
        borderLeftColor: "transparent",
        opacity,
        transform: [{ rotate }],
      }}
    />
  );
}
/**
 * The shot clock as a ring around the avatar that shrinks clockwise from the top as time runs
 * out. Drawn with two clipped half-arcs, so it needs no SVG dependency.
 */
function ClockRing({
  player,
  enabled,
  children,
}: {
  player: number;
  enabled: boolean;
  children: React.ReactNode;
}) {
  const active = session.progress.turn === player;
  const total = cueById(session.cueIds[player]).seconds;
  const seconds = active ? session.secondsLeft : total;
  const ticking =
    enabled &&
    active &&
    session.matchRules &&
    !session.running &&
    !session.progress.finished &&
    !session.progress.breakChoice;
  const urgent = clockUrgent(seconds, total, ticking);
  const pulse = useClockAlerts(player, seconds, urgent && enabled);
  const color = !enabled
    ? "transparent"
    : !active
      ? "#62849b"
      : urgent
        ? seconds <= 3
          ? "#ff543f"
          : "#ffb82e"
        : "#24dbb3";
  // The arc sweeps continuously on the native thread: one linear animation per turn from the
  // current remaining time to zero, restarted whenever the deadline changes.
  const angle = React.useRef(new Animated.Value(360)).current;
  const deadline = ticking ? session.turnDeadline : 0;
  useEffect(() => {
    angle.stopAnimation();
    if (!enabled) return void angle.setValue(0);
    if (!deadline) return void angle.setValue(360);
    const left = Math.max(0, deadline - Date.now());
    angle.setValue((left / (total * 1000)) * 360);
    // A zero-length native animation throws on Android; the ring is already at its end.
    if (left < 50) return;
    Animated.timing(angle, {
      toValue: 0,
      duration: left,
      easing: Easing.linear,
      useNativeDriver: true,
    }).start();
  }, [angle, enabled, deadline, total]);
  const rightRotate = angle.interpolate({
    inputRange: [0, 180, 360],
    outputRange: ["-135deg", "45deg", "45deg"],
  });
  const leftRotate = angle.interpolate({
    inputRange: [180, 360],
    outputRange: ["45deg", "225deg"],
    extrapolate: "clamp",
  });
  const leftOpacity = angle.interpolate({
    inputRange: [180, 181],
    outputRange: [0, 1],
    extrapolate: "clamp",
  });
  return (
    <Animated.View
      accessibilityLabel={
        enabled
          ? `Player ${player + 1} shot clock: ${seconds} seconds${ticking ? " remaining" : " · waiting"}`
          : undefined
      }
      style={{
        width: RING,
        height: RING,
        alignItems: "center",
        justifyContent: "center",
        transform: [{ scale: pulse }],
      }}
    >
      {enabled && (
        <View
          style={{
            position: "absolute",
            width: RING,
            height: RING,
            borderRadius: RING / 2,
            borderWidth: RING_WIDTH,
            borderColor: "#ffffff1c",
          }}
        />
      )}
      <View
        style={{
          position: "absolute",
          left: RING / 2,
          width: RING / 2,
          height: RING,
          overflow: "hidden",
        }}
      >
        <View style={{ marginLeft: -RING / 2 }}>
          <Arc color={color} rotate={rightRotate} />
        </View>
      </View>
      <View
        style={{
          position: "absolute",
          left: 0,
          width: RING / 2,
          height: RING,
          overflow: "hidden",
        }}
      >
        <Arc color={color} rotate={leftRotate} opacity={leftOpacity} />
      </View>
      {children}
      {enabled && ticking && urgent && (
        <View style={s.ringBadge}>
          <Text style={[s.ringBadgeText, { color }]}>{seconds}</Text>
        </View>
      )}
    </Animated.View>
  );
}
/**
 * Call-outs under the top bar that fade on their own. A match says only what the moment needs:
 * the player's group, a clock running out, a shot refused for want of a call. One shows at a
 * time: two that come up together (a clock running out on the break) take turns, and one that no
 * longer holds when its turn comes is dropped.
 */
function Announcements({ items }: { items: Callout[] }) {
  const [shown, setShown] = useState(-1);
  const motion = useRef(new Animated.Value(0)).current;
  const live = useRef(items);
  live.current = items;
  const seen = useRef<string[]>([]).current;
  const queue = useRef<number[]>([]).current;
  const advance = () => {
    let next = queue.shift() ?? -1;
    while (next >= 0 && !live.current[next].text) next = queue.shift() ?? -1;
    setShown(next);
  };
  useEffect(() => {
    for (const i of newCallouts(items, seen, Date.now()))
      if (i !== shown && !queue.includes(i)) queue.push(i);
    if (shown < 0 || !items[shown].text) advance();
  }, [items.map((c) => `${c.stamp ?? ""}|${c.text}`).join("\n")]);
  useEffect(() => {
    if (shown < 0) return;
    motion.setValue(0);
    const animation = Animated.sequence([
      Animated.timing(motion, {
        toValue: 1,
        duration: 220,
        useNativeDriver: true,
      }),
      Animated.delay(2100),
      Animated.timing(motion, {
        toValue: 0,
        duration: 260,
        useNativeDriver: true,
      }),
    ]);
    animation.start(({ finished }) => {
      if (finished) advance();
    });
    return () => animation.stop();
  }, [shown]);
  if (shown < 0 || !items[shown].text) return null;
  return (
    <Animated.View
      pointerEvents="none"
      accessibilityLiveRegion="assertive"
      style={{
        position: "absolute",
        // Clear of the connection banner, which sits right under the player cards.
        top: 102,
        alignSelf: "center",
        zIndex: 20,
        opacity: motion,
        transform: [
          {
            translateY: motion.interpolate({
              inputRange: [0, 1],
              outputRange: [-16, 0],
            }),
          },
        ],
        backgroundColor: "#10211ff5",
        borderColor: "#dcc28c",
        borderWidth: 1,
        borderRadius: 18,
        paddingVertical: 14,
        paddingHorizontal: 28,
        alignItems: "center",
      }}
    >
      <Text
        style={{
          color: "#f8e4b3",
          fontSize: 23,
          fontWeight: "900",
          letterSpacing: 2,
        }}
      >
        {items[shown].text}
      </Text>
    </Animated.View>
  );
}
function Game({
  onExit,
  competitive = false,
  exitBusy = false,
  exitError = "",
  playerName = "YOU",
  playerAvatar = 0,
  playerCountry = "",
  playerLevel = 1,
  playerStats,
  modeLabel = "LOCAL PRACTICE",
  allowedSkins = [0],
  online: isOnline = false,
  result = null,
  onPlayAgain,
  adFree = false,
  onReveal,
}: TableProps) {
  const insets = useSafeAreaInsets();
  useSyncExternalStore(session.subscribe, session.snapshot);
  useSyncExternalStore(online.subscribe, online.snapshot);
  // Quick chat reaches every rival: the server relays it online, the computer answers here.
  const rivalChat = useRivalChat(!isOnline && !!session.cpu);
  const bubble = isOnline ? online.bubble : rivalChat.bubble;
  const chatMenu = (drop?: "up") =>
    isOnline ? (
      <EmoteBar
        drop={drop}
        emotes={online.emotes}
        emojiFrom={online.emojiFrom}
        onPick={(i) => online.emote(i)}
      />
    ) : (
      <EmoteBar
        drop={drop}
        emotes={CHAT}
        emojiFrom={EMOTES.length}
        onPick={rivalChat.say}
      />
    );
  useEffect(() => {
    if (competitive && !adFree) void prepareInterstitial();
  }, [competitive, adFree]);
  // House-rival racks open with the same VS card as online ones; the clock waits for it.
  const [cpuIntro] = useState(() =>
    session.cpu && session.shots === 0 ? Date.now() + 2400 : 0,
  );
  useEffect(() => {
    if (cpuIntro)
      session.turnDeadline = cpuIntro + session.activeCue.seconds * 1000;
  }, [cpuIntro]);
  // The server sends the result as the last shot starts; reveal it when the phone has shown it.
  const [, setTick] = useState(0);
  const live = isOnline ? online.result : null;
  useEffect(() => {
    if (!live || Date.now() >= live.revealAt) return;
    const t = setTimeout(
      () => setTick((n) => n + 1),
      live.revealAt - Date.now(),
    );
    return () => clearTimeout(t);
  }, [live]);
  const pick = session.pocketCall;
  const selected = pick?.kind === "selected" ? pick.index : null;
  useEffect(() => {
    if (selected !== null && Platform.OS !== "web")
      Haptics.selectionAsync().catch(() => {});
  }, [selected]);
  const liveResult: MatchResult | null =
    live && Date.now() >= live.revealAt
      ? {
          won: live.won,
          draw: live.draw,
          kicker: live.reason === "gone" ? "MATCH OVER" : undefined,
          title:
            live.reason === "gone"
              ? "Table closed"
              : live.draw
                ? "Match abandoned"
                : live.won
                  ? "You win"
                  : `${session.opponentName} wins`,
          note:
            live.reason === "gone"
              ? "It ended while you were offline."
              : live.reason === "resign"
                ? live.won
                  ? `${session.opponentName} resigned.`
                  : "You resigned."
                : live.reason === "disconnect"
                  ? live.won
                    ? `${session.opponentName} did not come back.`
                    : "You were away too long."
                  : live.reason === "idle"
                    ? live.won
                      ? `${session.opponentName} let the clock run out three times.`
                      : "Three turns ran out in a row."
                    : live.draw
                      ? "Both players left."
                      : eightBallNote(session.progress, session.opponentName),
          xp: live.xp,
          trophies: live.trophies,
        }
      : null;
  const shownResult = isOnline ? liveResult : result;
  const win = useWindowDimensions();
  // Landscape-locked: the reported orientation can lag on device, so derive it from the sizes.
  const width = Math.max(win.width, win.height),
    height = Math.min(win.width, win.height);
  const [panel, setPanel] = useState<
    "skins" | "drills" | "spin" | "settings" | "quit" | "you" | "rival" | null
  >(null);
  const [code, setCode] = useState("");
  // Android's back button: the quit dialog during a rack; once the result is up it leaves the
  // table as "Leave table" does; while the result is on its way it does nothing.
  const leaving = useRef(false);
  const onBack = useRef(() => {});
  onBack.current = () => {
    if (competitive && shownResult) {
      if (leaving.current) return;
      leaving.current = true;
      void afterMatch(adFree)
        .then(() => onExit?.())
        .finally(() => (leaving.current = false));
    } else if (!(competitive && session.progress.finished)) setPanel("quit");
  };
  useEffect(() => {
    const h = BackHandler.addEventListener("hardwareBackPress", () => {
      onBack.current();
      return true;
    });
    return () => h.remove();
  }, []);
  useEffect(() => {
    if (Platform.OS !== "web" || !competitive) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [competitive]);
  const host = useTableHost();
  // Until the shared 3D scene has drawn its first frame (the first seconds after launch, or
  // after a retry) the 2D table stands in, so a match never opens onto an empty stage.
  const compatibility = host.compatibility || !host.ready,
    renderError = host.error;
  useEffect(() => {
    tableHost.setActive(true);
    return () => tableHost.setActive(false);
  }, []);
  const turn = session.progress.turn;
  // The table coming back from the opponent sounds and buzzes, so a player looking away notices.
  const holder = session.cpu || session.remote ? turn : -1;
  const lastHolder = useRef(holder);
  useEffect(() => {
    if (holder === 0 && lastHolder.current === 1 && !session.progress.finished)
      yourTurn();
    lastHolder.current = holder;
  }, [holder]);
  // The player's own foul gets the warning sound and buzz (the opponent's hands them the table).
  // Not once the rack is decided: the drum roll and the result have the stage.
  const fouled =
    !session.replaying &&
    !session.running &&
    holder !== 0 &&
    !session.progress.finished &&
    !(session.remote && online.result) &&
    (session.progress.scratch || (!!competitive && !!session.progress.foul));
  const lastFoul = useRef(fouled);
  useEffect(() => {
    if (fouled && !lastFoul.current) warn();
    lastFoul.current = fouled;
  }, [fouled]);
  // Who opens each rack against a rival, once the VS card has gone, with a double buzz when it
  // is this player.
  const introUntil = Math.max(cpuIntro, online.match?.introUntil ?? 0);
  useEffect(() => {
    const wait = introUntil - Date.now();
    if (wait <= 0) return;
    const t = setTimeout(() => setTick((n) => n + 1), wait + 20);
    return () => clearTimeout(t);
  }, [introUntil]);
  const breaker =
    holder >= 0 &&
    session.shots === 0 &&
    !session.progress.finished &&
    Date.now() > introUntil
      ? holder === 0
        ? "YOU BREAK"
        : `${session.opponentName.toUpperCase()} BREAKS`
      : "";
  useEffect(() => {
    if (breaker === "YOU BREAK") youBreak();
  }, [breaker]);
  // After the opponent's foul the cue ball can be moved, though it may never have left the
  // cloth. A run-out clock has its own banner.
  const ballInHand =
    competitive &&
    session.showsInHand &&
    session.progress.foul !== "Time expired"
      ? "BALL IN HAND"
      : "";
  const compact = height < 560;
  const tableHeight = stageHeight(width, height);
  // The table is full bleed to the glass; only the HUD keeps clear of the notch and the home
  // indicator. Scene fits the rack inside these margins, so widening them here moves the table,
  // it never crops it.
  // Measured, not assumed: Android's taller text made the player cards cover the top pockets.
  // Everything the player needs sits in two side columns, so the table takes the full height
  // and only the measured column widths come off its length.
  const [bands, setBands] = useState({ top: 54 });
  const measure = (edge: "top") => (e: LayoutChangeEvent) => {
    const v = Math.round(e.nativeEvent.layout.height);
    setBands((b) => (b[edge] === v ? b : { ...b, [edge]: v }));
  };
  // Both players share one slim bar above the table and the shot controls ride the side rails,
  // the reference game's layout, so the table keeps as much of the screen as its shape allows.
  session.hud = tableHud(insets, bands.top);
  return (
    <View style={s.root} pointerEvents="box-none">
      <StatusBar hidden />
      <Audio />
      <View
        style={[s.stage, { height: tableHeight, maxWidth: 1700 }]}
        pointerEvents="box-none"
      >
        <Announcements
          items={[
            {
              text: session.progress.groups[0]
                ? `YOU ARE ${session.progress.groups[0].toUpperCase()}`
                : "",
            },
            {
              text: session.timedOutBy ? "BALL IN HAND" : "TIME’S UP",
              stamp: session.timedOut,
            },
            { text: "CALL A POCKET", stamp: session.callRefused },
            { text: breaker },
            { text: ballInHand },
          ]}
        />
        {isOnline && online.match && (
          <VsIntro
            until={online.match.introUntil}
            me={{
              name: playerName,
              avatar: playerAvatar,
              country: playerCountry,
              caption: `LV ${playerLevel}`,
            }}
            them={{
              name: online.match.opponent.name,
              avatar: online.match.opponent.avatar,
              country: online.match.opponent.country,
              caption: `LV ${online.match.opponent.level} · ${online.match.opponent.trophies} trophies`,
            }}
            title={`${online.match.venue.name.toUpperCase()} · ${online.match.private ? "FRIENDLY" : "ONLINE"}`}
            formatLabel="ONLINE • 1 VS 1"
          />
        )}
        {!!cpuIntro && session.cpu && (
          <VsIntro
            until={cpuIntro}
            me={{
              name: playerName,
              avatar: playerAvatar,
              country: playerCountry,
              caption: `LV ${playerLevel}`,
            }}
            them={{
              name: session.cpu.name,
              avatar: session.cpu.avatar,
              caption: `House rival · ${session.cpu.tier}`,
            }}
            title={modeLabel.toUpperCase()}
            formatLabel="HEAD TO HEAD"
          />
        )}
        <Tutorial
          active={
            session.shots === 0 &&
            !session.cpuTurn &&
            !session.running &&
            // After "YOU BREAK" has faded, so a first match never shows two instructions at once.
            Date.now() > (introUntil && introUntil + 2600)
          }
        />
        {isOnline &&
          !online.result &&
          (online.netDown ? (
            <NetBanner
              down
              text={online.noInternet ? "You're offline" : "Reconnecting"}
            />
          ) : online.opponentAwayUntil ? (
            <AwayBanner
              until={online.opponentAwayUntil}
              name={session.opponentName}
            />
          ) : online.netSlow || online.opponentSlow ? (
            <NetBanner
              down={false}
              text={
                online.netSlow
                  ? "Your connection is slow"
                  : `${session.opponentName}'s connection is slow`
              }
            />
          ) : null)}
        {bubble && (
          <EmoteBubble
            text={bubble.text}
            at={bubble.at}
            side={bubble.mine ? "left" : "right"}
          />
        )}
        <View
          style={[
            s.topBar,
            {
              top: 8 + insets.top,
              left: 14 + insets.left,
              right: 14 + insets.right,
            },
          ]}
          onLayout={measure("top")}
        >
          <View style={s.barSide}>
            <Button label="Table settings" onPress={() => setPanel("settings")}>
              <Feather name="menu" size={20} color={C.ink} />
            </Button>
            <Tap
              accessibilityRole="button"
              accessibilityLabel="Your player card"
              onPress={() => setPanel("you")}
              style={({ pressed }) => [
                s.playerStrip,
                turn === 0 && s.activePlayerCard,
                pressed && { opacity: 0.8 },
              ]}
            >
              <ClockRing player={0} enabled={competitive}>
                <Avatar variant={playerAvatar} />
              </ClockRing>
              <View style={s.stripText}>
                <Text numberOfLines={1} style={s.playerName}>
                  {playerName.toUpperCase()}
                  {turn === 0 ? " ◂" : ""}
                </Text>
                <PlayerBalls player={0} compact />
              </View>
            </Tap>
            {(isOnline || !!session.cpu) && chatMenu()}
          </View>
          <View style={s.barCentre} pointerEvents="box-none">
            {/* A match leaves the table to speak: the balls under each name tell the rest. */}
            <View style={s.barStatus} pointerEvents="none">
              <Text
                style={[s.shotStatus, session.replaying && { color: C.gold }]}
              >
                {session.replaying
                  ? "▶ REPLAY"
                  : competitive
                    ? ""
                    : session.running
                      ? session.progress.shotPots.length
                        ? `POTTED: ${session.progress.shotPots.join(", ")}`
                        : ""
                      : session.cpuTurn
                        ? `${session.opponentName.toUpperCase()}’S SHOT`
                        : session.placement
                          ? session.headStringPlacement
                            ? "BEHIND THE LINE"
                            : "BALL IN HAND"
                          : session.progress.finished
                            ? session.drill === "lucky"
                              ? "SHOT TAKEN"
                              : "RACK OVER"
                            : `${turn === 0 ? "YOUR" : `${session.opponentName.toUpperCase()}’S`} TURN`}
              </Text>
              {!session.replaying &&
                !competitive &&
                session.progress.scratch && (
                  <Text style={s.scratchLabel}>
                    {foulShort(session.progress.foul)}
                  </Text>
                )}
              {!competitive &&
                !session.running &&
                !session.placement &&
                !!session.coach && (
                  <Text
                    style={s.coachLabel}
                    numberOfLines={2}
                    accessibilityLiveRegion="polite"
                  >
                    COACH · {session.coach}
                  </Text>
                )}
            </View>
          </View>
          <View style={[s.barSide, { justifyContent: "flex-end" }]}>
            <Tap
              accessibilityRole="button"
              accessibilityLabel="Opponent player card"
              disabled={!session.cpu && !session.remote}
              onPress={() => setPanel("rival")}
              style={({ pressed }) => [
                s.playerStrip,
                turn === 1 && s.activePlayerCard,
                pressed && { opacity: 0.8 },
                // Drills and practice have no second player.
                !competitive && !session.cpu && { opacity: 0 },
              ]}
              pointerEvents={!competitive && !session.cpu ? "none" : "auto"}
            >
              <View style={[s.stripText, { alignItems: "flex-end" }]}>
                <Text numberOfLines={1} style={s.playerName}>
                  {turn === 1 ? "▸ " : ""}
                  {session.opponentName.toUpperCase()}
                  {session.cpu ? (
                    <Text style={s.houseTag}> · HOUSE</Text>
                  ) : null}
                </Text>
                <PlayerBalls player={1} compact />
              </View>
              <ClockRing player={1} enabled={competitive}>
                <Avatar
                  opponent
                  variant={
                    session.cpu?.avatar ??
                    session.remote?.avatar ??
                    (playerAvatar === 0 ? 1 : 0)
                  }
                />
              </ClockRing>
            </Tap>
            <Button
              label="Switch camera"
              disabled={compatibility}
              active={session.camera === "aim"}
              onPress={() => {
                session.camera = session.camera === "table" ? "aim" : "table";
                session.notify();
              }}
            >
              <Feather
                name="video"
                size={19}
                color={session.camera === "aim" ? C.gold : C.ink}
              />
            </Button>
          </View>
        </View>
        {compatibility && (
          <View style={[s.canvas, { top: 0, bottom: 0, left: 0, right: 0 }]}>
            <CompatibilityTable />
          </View>
        )}
        {host.compatibility && (
          <Tap
            accessibilityRole="button"
            accessibilityLabel="Retry 3D table"
            onPress={() => tableHost.retry()}
            style={{
              position: "absolute",
              top: 60 + insets.top,
              alignSelf: "center",
              padding: 8,
            }}
          >
            <Text style={[s.description, { fontSize: 10 }]}>
              Compatibility view · Retry 3D
            </Text>
          </Tap>
        )}
        {renderError ? (
          <View
            style={[
              s.error,
              StyleSheet.absoluteFill,
              { backgroundColor: C.bg },
            ]}
          >
            <Text style={s.title}>The table couldn’t load.</Text>
            <Text style={s.description}>{renderError}</Text>
            <Button
              label="Use compatibility table"
              onPress={() => tableHost.useCompatibility()}
            />
            <Button label="Reload table" onPress={() => tableHost.retry()} />
          </View>
        ) : null}
        <View style={[s.shotPower, { left: 12 + insets.left }]}>
          <Power compact />
        </View>
        <View style={[s.shotSpin, { right: 10 + insets.right }]}>
          <Tap
            accessibilityRole="button"
            accessibilityLabel="Adjust spin"
            disabled={session.running || session.cpuTurn}
            onPress={() => setPanel("spin")}
            style={({ pressed }) => [
              s.spinButtonFrame,
              pressed && { opacity: 0.75 },
              (session.running || session.cpuTurn) && { opacity: 0.35 },
            ]}
          >
            <Spin size={34} />
          </Tap>
          <Text style={s.controlCaption}>SPIN</Text>
          <View style={{ marginTop: 12, alignItems: "center", gap: 6 }}>
            <FineAim />
            <Text style={s.controlCaption}>AIM</Text>
          </View>
        </View>
        <View
          style={[s.bottomCentre, { bottom: 2 + insets.bottom }]}
          pointerEvents="box-none"
        >
          {session.drill === "break" &&
          session.shots === 0 &&
          !session.cpuTurn &&
          !session.running &&
          !session.placement &&
          !session.progress.breakChoice ? (
            <Tap
              accessibilityRole="button"
              accessibilityLabel="Place break cue"
              hitSlop={8}
              onPress={() => session.pickUpCue()}
              style={({ pressed }) => [
                s.replayPill,
                { marginLeft: 0 },
                pressed && { opacity: 0.7 },
              ]}
            >
              <Text style={s.replayPillText}>PLACE CUE BALL</Text>
            </Tap>
          ) : null}
          {/* Potted balls line up on the bottom rail in the order they dropped, like a table's
              ball return, so a ball potted on an open table is seen before groups are decided. */}
          {((!competitive && session.canReplay) ||
            session.progress.returned.length > 0) && (
            <View
              style={s.pottedRow}
              pointerEvents="box-none"
              accessibilityLiveRegion="polite"
              accessibilityLabel={
                session.progress.returned.length
                  ? `Potted: ${session.progress.returned.join(", ")}`
                  : "No balls potted yet"
              }
            >
              {!competitive && session.canReplay && (
                <Tap
                  accessibilityRole="button"
                  accessibilityLabel="Watch replay of the last shot"
                  hitSlop={8}
                  onPress={() => session.startReplay()}
                  style={({ pressed }) => [
                    s.replayPill,
                    pressed && { opacity: 0.7 },
                  ]}
                >
                  <Text style={s.replayPillText}>▶ REPLAY</Text>
                </Tap>
              )}
              <BallReturn narrow={width < 690} />
            </View>
          )}
        </View>
        {competitive && shownResult && (
          <ResultCard
            result={shownResult}
            primary={
              isOnline
                ? online.opponentLeft || live?.reason === "gone"
                  ? undefined
                  : () => online.rematch()
                : onPlayAgain &&
                  (() => afterMatch(adFree).then(() => onPlayAgain()))
            }
            primaryLabel={
              isOnline
                ? online.rematchOffered
                  ? "Accept rematch"
                  : online.rematchAsked
                    ? "Waiting…"
                    : "Rematch"
                : "Play again"
            }
            primaryDisabled={isOnline && online.rematchAsked}
            primaryStays={isOnline}
            status={
              isOnline
                ? online.opponentLeft
                  ? `${session.opponentName} left the table.`
                  : online.rematchOffered
                    ? `${session.opponentName} wants a rematch!`
                    : online.error
                : undefined
            }
            secondaryLabel="Leave table"
            onSecondary={() => afterMatch(adFree).then(() => onExit?.())}
            onReveal={onReveal}
            chat={
              (isOnline ? !online.opponentLeft : !!session.cpu) &&
              chatMenu("up")
            }
          />
        )}
        {competitive &&
          !shownResult &&
          session.progress.finished &&
          !session.running && (
            <View style={s.finishOverlay} pointerEvents="none">
              <Enter style={s.finishCard}>
                <Text style={s.finishTitle}>Rack over</Text>
              </Enter>
            </View>
          )}
        {/* A Daily Aim table "finishes" with its one shot; the club shows that verdict. */}
        {!competitive &&
          session.progress.finished &&
          !session.running &&
          session.drill !== "lucky" && (
            <View style={s.finishOverlay}>
              <Enter style={s.finishCard} accessibilityLiveRegion="polite">
                <Text style={s.finishTitle}>
                  {competitive
                    ? localWinner(session.progress) === 0
                      ? "You win"
                      : `${session.cpu?.name || "Player 2"} wins`
                    : "Rack complete"}
                </Text>
                <Text style={s.description}>
                  {session.progress.returned.includes(8)
                    ? "8 ball down."
                    : "Every object ball is pocketed."}
                </Text>
                {!competitive && (
                  <Press
                    accessibilityRole="button"
                    accessibilityLabel="Play again"
                    style={s.playAgain}
                    onPress={() => session.reset("break")}
                  >
                    <Text style={s.playAgainText}>PLAY AGAIN · FULL RACK</Text>
                  </Press>
                )}
                {onExit && (
                  <Button
                    label={
                      exitBusy
                        ? "Saving…"
                        : competitive
                          ? "Choose another venue"
                          : "Return to club"
                    }
                    onPress={() => {
                      if (!exitBusy) onExit();
                    }}
                  />
                )}
                {session.drill !== "break" && (
                  <Button
                    label="Repeat drill"
                    onPress={() => session.reset(session.drill)}
                  />
                )}
              </Enter>
            </View>
          )}
        {win.width < win.height && Platform.OS !== "web" && (
          <View style={s.rotate}>
            <Text style={s.title}>A wider perspective.</Text>
            <Text style={s.description}>Rotate your phone to play.</Text>
          </View>
        )}
      </View>
      <Modal
        supportedOrientations={["landscape"]}
        transparent
        visible={panel === "spin"}
        animationType="fade"
        onRequestClose={() => setPanel(null)}
      >
        <Tap
          accessibilityRole="button"
          accessibilityLabel="Dismiss spin picker"
          onPress={() => setPanel(null)}
          style={s.scrim}
        >
          <Spin
            size={compact ? 210 : 260}
            editable
            onRelease={() => setPanel(null)}
          />
        </Tap>
      </Modal>
      <Modal
        supportedOrientations={["landscape"]}
        transparent
        visible={panel !== null && panel !== "spin"}
        animationType="fade"
        onRequestClose={() => setPanel(null)}
      >
        <View style={s.scrim}>
          <ScrollView
            style={[
              s.panel,
              {
                maxWidth: panel === "settings" ? 490 : 360,
                padding: 0,
                maxHeight: "92%",
                flexGrow: 0,
              },
            ]}
            contentContainerStyle={{ padding: 18 }}
            showsVerticalScrollIndicator={false}
          >
            <View style={s.panelTop}>
              <Text style={s.eyebrow}>
                {panel === "skins"
                  ? "THE COLLECTION"
                  : panel === "drills"
                    ? "THE PRACTICE ROOM"
                    : panel === "spin"
                      ? "CONTROL THE CUE BALL"
                      : panel === "you" || panel === "rival"
                        ? "PLAYER CARD"
                        : "YOUR TABLE"}
              </Text>
              <Button label="Close" onPress={() => setPanel(null)}>
                <Text style={s.close}>×</Text>
              </Button>
            </View>
            {panel === "skins" && (
              <>
                <Text style={s.panelTitle}>Tables</Text>
                <FlatList
                  horizontal
                  data={skins}
                  keyExtractor={(item) => item.id}
                  style={{ marginTop: 24 }}
                  showsHorizontalScrollIndicator={false}
                  renderItem={({ item, index: i }) => (
                    <Tap
                      accessibilityRole="button"
                      accessibilityLabel={`Select ${item.name}`}
                      key={item.id}
                      disabled={!allowedSkins.includes(i)}
                      onPress={() => {
                        session.skin = i;
                        session.notify();
                        setPanel(null);
                      }}
                      style={[
                        s.skinCard,
                        { width: 170, flex: 0, marginRight: 12 },
                        session.skin === i && { borderColor: C.gold },
                      ]}
                    >
                      <View
                        style={[
                          s.skinPreview,
                          {
                            backgroundColor: item.wood,
                            borderColor: item.metal,
                          },
                        ]}
                      >
                        <View
                          style={[s.skinCloth, { backgroundColor: item.cloth }]}
                        >
                          {[0, 1, 2, 3].map((j) => (
                            <View
                              key={j}
                              style={[
                                s.previewPocket,
                                {
                                  left: j % 2 ? "auto" : -3,
                                  right: j % 2 ? -3 : "auto",
                                  top: j < 2 ? -3 : "auto",
                                  bottom: j >= 2 ? -3 : "auto",
                                },
                              ]}
                            />
                          ))}
                        </View>
                      </View>
                      <Text style={s.skinName}>{item.name}</Text>
                      <Text style={s.skinCaption}>
                        {i === session.skin
                          ? "ON YOUR TABLE"
                          : !allowedSkins.includes(i)
                            ? "LEVEL LOCKED"
                            : "TRY THIS FINISH"}
                      </Text>
                    </Tap>
                  )}
                />
              </>
            )}
            {panel === "drills" && (
              <>
                <Text style={s.panelTitle}>Drills</Text>
                <View style={s.drills}>
                  {[
                    {
                      id: "break",
                      name: "The opening break",
                      detail: "A full rack. A clean slate.",
                    },
                    {
                      id: "pocket",
                      name: "Pocket control",
                      detail: "A straight pot.",
                    },
                    {
                      id: "finish",
                      name: "Finish the rack",
                      detail: "Pot the 8 ball, then start your next rack.",
                    },
                    {
                      id: "cut",
                      name: "Find your angle",
                      detail: "Cut shots and pocket control.",
                    },
                    {
                      id: "spin",
                      name: "Master the cue ball",
                      detail: "A straight shot for draw and follow.",
                    },
                    {
                      id: "open",
                      name: "Open practice",
                      detail: "A little room to experiment.",
                    },
                  ].map((d) => (
                    <Tap
                      key={d.id}
                      accessibilityRole="button"
                      accessibilityLabel={d.name}
                      onPress={() => {
                        session.reset(d.id);
                        setPanel(null);
                      }}
                      style={s.drill}
                    >
                      <View>
                        <Text style={s.drillName}>{d.name}</Text>
                        <Text style={s.description}>{d.detail}</Text>
                      </View>
                      <Text style={s.chevron}>↗</Text>
                    </Tap>
                  ))}
                </View>
                {!competitive && (
                  <>
                    <Text style={[s.eyebrow, { marginTop: 18 }]}>
                      SHARE A RUN
                    </Text>
                    <TextInput
                      accessibilityLabel="Replay code"
                      value={code}
                      onChangeText={setCode}
                      placeholder="Paste a CM1 code"
                      placeholderTextColor="#65758a"
                      autoCapitalize="none"
                      autoCorrect={false}
                      style={s.codeInput}
                    />
                    <View style={s.actions}>
                      <Button
                        label="Watch code"
                        disabled={!code.trim()}
                        onPress={() => {
                          if (session.playCode(code)) setPanel(null);
                          else setCode("");
                        }}
                      />
                      <Button
                        label="Share this run"
                        disabled={!session.replayShots.length}
                        onPress={() => {
                          void Share.share({
                            message: encodeReplay(
                              session.drill,
                              session.replayShots,
                            ),
                          });
                        }}
                      />
                    </View>
                  </>
                )}
                <View style={s.actions}>
                  {!competitive && (
                    <Button
                      label="Watch replay"
                      disabled={!session.canReplay}
                      onPress={() => {
                        session.startReplay();
                        setPanel(null);
                      }}
                    />
                  )}
                  <Button
                    label="Repeat last shot"
                    disabled={session.running || !session.saved}
                    onPress={() => {
                      session.repeat();
                      setPanel(null);
                    }}
                  />
                  <Button
                    label="Place cue ball"
                    disabled={session.running || session.cpuTurn}
                    onPress={() => {
                      session.placement = true;
                      session.message = "Tap a clear spot on the cloth.";
                      session.notify();
                      setPanel(null);
                    }}
                  />
                </View>
              </>
            )}
            {panel === "quit" && (
              <>
                <Text style={s.panelTitle}>Quit match?</Text>
                {!!exitError && <Text style={s.description}>{exitError}</Text>}
                <Text style={s.description}>
                  {isOnline
                    ? "Resigning counts as a loss."
                    : competitive
                      ? "Leaving counts as a loss."
                      : "You will leave this rack and lose your current progress."}
                </Text>
                <Button label="Keep playing" onPress={() => setPanel(null)} />
                <Button
                  label={exitBusy ? "Saving…" : isOnline ? "Resign" : "Quit"}
                  onPress={() => {
                    if (!exitBusy) onExit?.();
                  }}
                />
              </>
            )}
            {panel === "you" && (
              <StatsSheet
                name={playerName}
                avatar={playerAvatar}
                stats={playerStats}
              />
            )}
            {panel === "rival" && session.remote && (
              <>
                <View style={s.statHead}>
                  <Avatar opponent variant={session.remote.avatar} />
                  <View>
                    <Text style={s.panelTitle}>
                      {session.remote.name} {flag(session.remote.country)}
                    </Text>
                    <Text style={s.description}>Online player</Text>
                  </View>
                </View>
                <View style={s.statGrid}>
                  <Stat label="LEVEL" value={session.remote.level} />
                  <Stat label="TROPHIES" value={session.remote.trophies} />
                  <Stat
                    label="ONLINE WINS"
                    value={online.match?.opponent.wins ?? 0}
                  />
                  <Stat
                    label="SHOT CLOCK"
                    value={`${cueById(session.cueIds[1]).seconds}s`}
                  />
                </View>
              </>
            )}
            {panel === "rival" && session.cpu && (
              <>
                <View style={s.statHead}>
                  <Avatar opponent variant={session.cpu.avatar} />
                  <View>
                    <Text style={s.panelTitle}>{session.cpu.name}</Text>
                    <Text style={s.description}>{session.cpu.motto}</Text>
                  </View>
                </View>
                <View style={s.statGrid}>
                  <Stat label="TIER" value={session.cpu.tier} />
                  <Stat label="STYLE" value={session.cpu.style || "steady"} />
                  <Stat
                    label="SKILL"
                    value={`${Math.round(session.cpu.skill * 100)}%`}
                  />
                  <Stat
                    label="SHOT CLOCK"
                    value={`${cueById(session.cueIds[1]).seconds}s`}
                  />
                </View>
                <Text style={s.description}>
                  A house player. Skill follows your recent results.
                </Text>
              </>
            )}
            {panel === "settings" && (
              <>
                <Text style={s.panelTitle}>Table menu</Text>
                <Text style={s.description}>{modeLabel}</Text>
                {onExit && (
                  <Button label="Quit match" onPress={() => setPanel("quit")} />
                )}
                {!competitive && (
                  <View style={s.actions}>
                    <Button
                      label="Table collection"
                      onPress={() => setPanel("skins")}
                    />
                    <Button
                      label="Practice drills"
                      onPress={() => setPanel("drills")}
                    />
                  </View>
                )}
                <View style={s.actions}>
                  {!competitive && (
                    <Button
                      label="New full rack"
                      onPress={() => {
                        session.reset("break");
                        setPanel(null);
                      }}
                    />
                  )}
                  <Button
                    label={
                      session.directCue
                        ? "Drag cue to aim · On"
                        : "Drag cue to aim · Off"
                    }
                    active={session.directCue}
                    onPress={() => setDirectCue(!session.directCue)}
                  />
                  <Button
                    label={session.sound ? "Sound on" : "Sound off"}
                    active={session.sound}
                    onPress={() => setSound(!session.sound)}
                  />
                  {!competitive && (
                    <Button
                      label="Reset table"
                      onPress={() => {
                        session.reset();
                        setPanel(null);
                      }}
                    />
                  )}
                </View>
                {/* Developer numbers; "prototype" wording in a store build reads as unfinished software. */}
                {__DEV__ && (
                  <View style={s.diagnostics}>
                    <Text style={s.eyebrow}>LOCAL PERFORMANCE</Text>
                    <Text style={s.description}>
                      {session.fps || "—"} fps ·{" "}
                      {session.p95 ? session.p95.toFixed(1) : "—"} ms p95 frame
                      time
                    </Text>
                    {session.lastPerformance && (
                      <Text style={s.description}>
                        Last shot: {session.lastPerformance.fps.toFixed(1)} fps
                        · {session.lastPerformance.p95.toFixed(1)} ms p95 ·{" "}
                        {session.lastPerformance.over20ms}/
                        {session.lastPerformance.frames} frames over 20 ms
                      </Text>
                    )}
                    <Text style={s.description}>
                      Physics: 240 Hz with adaptive contact substeps.
                    </Text>
                  </View>
                )}
              </>
            )}
          </ScrollView>
        </View>
      </Modal>
    </View>
  );
}
const s = StyleSheet.create({
  // Computer rivals are always labelled as such, in every place their name appears.
  houseTag: { color: "#9fc0d6", fontSize: 10, fontWeight: "800" },
  finishOverlay: {
    position: "absolute",
    top: 88,
    bottom: 62,
    left: 54,
    right: 54,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#07101a66",
  },
  finishCard: {
    width: 230,
    padding: 16,
    gap: 10,
    borderRadius: 18,
    backgroundColor: "#142334f5",
    borderWidth: 1,
    borderColor: "#637786",
    alignItems: "stretch",
  },
  finishTitle: {
    color: "#fff8e8",
    fontSize: 25,
    fontWeight: "700",
    textAlign: "center",
  },
  playAgain: {
    minHeight: 48,
    borderRadius: 9,
    backgroundColor: "#e1c287",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 12,
  },
  playAgainText: {
    fontWeight: "800",
    fontSize: 12,
    letterSpacing: 0.8,
    color: "#142334",
  },
  ballRow: { flexDirection: "row", gap: 2, alignItems: "center" },
  ballBadge: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 1,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  ballStripe: { position: "absolute", height: 8, left: 0, right: 0 },
  ballDigit: {
    fontSize: 8,
    fontWeight: "800",
    color: "#121820",
    backgroundColor: "#fff9e9",
    width: 10,
    height: 10,
    lineHeight: 10,
    textAlign: "center",
    borderRadius: 7,
  },
  // Two digits (10 to 15) need a wider spot and a smaller face, or they clip to "1".
  ballDigits: {
    width: 13,
    height: 11,
    lineHeight: 11,
    fontSize: 7,
    letterSpacing: -0.4,
  },
  potSlash: {
    position: "absolute",
    width: 24,
    height: 2,
    backgroundColor: "#e5efff",
    transform: [{ rotate: "-45deg" }],
  },
  emptyBall: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: "#405168",
    backgroundColor: "#0b111e",
  },
  groupLabel: {
    color: "#d1e9f3",
    fontSize: 10,
    fontWeight: "600",
    letterSpacing: 0.8,
    marginTop: 3,
  },
  pottedRack: {
    position: "absolute",
    right: 8,
    top: "64%",
    bottom: 70,
    width: 154,
    alignItems: "center",
    gap: 6,
  },
  pottedColumn: {
    flex: 1,
    flexWrap: "wrap",
    alignContent: "center",
    justifyContent: "flex-start",
    gap: 4,
  },
  returnLabel: {
    color: "#bec9d8",
    fontSize: 10,
    fontWeight: "700",
    letterSpacing: 1,
  },
  returnEmpty: { color: "#b6d1df", fontSize: 10 },
  scratchLabel: {
    color: "#ffc784",
    fontSize: 11,
    fontWeight: "700",
    marginLeft: 6,
  },
  sideColumn: {
    position: "absolute",
    width: 154,
    alignItems: "center",
    gap: 8,
    zIndex: 3,
  },
  playerCard: {
    width: 154,
    alignItems: "center",
    gap: 3,
    paddingHorizontal: 7,
    paddingVertical: 6,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "#ffffff1f",
    backgroundColor: "#0a1a27d9",
  },
  cardTop: { flexDirection: "row", alignItems: "center", gap: 6 },
  cardSub: { fontSize: 10, color: "#9fc2d6", fontWeight: "600" },
  activePlayerCard: {
    borderColor: "#2bf6c8",
    backgroundColor: "#0b393eea",
    boxShadow: "0 2px 16px #00000055",
  },
  playerName: {
    maxWidth: 136,
    color: "#fffdf3",
    fontSize: 13,
    fontWeight: "800",
    letterSpacing: 0.6,
  },
  playerState: {
    color: "#5de5ba",
    fontSize: 10,
    letterSpacing: 1,
    marginTop: 5,
  },
  avatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
    overflow: "hidden",
    alignItems: "center",
  },
  avatarHead: {
    position: "absolute",
    width: 23,
    height: 29,
    top: 8,
    borderRadius: 10,
  },
  avatarHair: {
    position: "absolute",
    width: 25,
    height: 10,
    top: 5,
    borderTopLeftRadius: 12,
    borderTopRightRadius: 12,
    backgroundColor: "#251e1b",
  },
  avatarShoulders: {
    position: "absolute",
    width: 44,
    height: 24,
    bottom: -10,
    borderRadius: 18,
  },
  avatarEyes: { position: "absolute", top: 21, flexDirection: "row", gap: 7 },
  avatarEye: {
    width: 3,
    height: 3,
    borderRadius: 2,
    backgroundColor: "#24212a",
  },
  shotPower: { position: "absolute", left: 26, top: "26%" },
  shotSpin: {
    position: "absolute",
    right: 22,
    top: "22%",
    alignItems: "center",
    gap: 8,
  },
  topBar: {
    position: "absolute",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 16,
    zIndex: 3,
  },
  bottomBar: {
    position: "absolute",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    zIndex: 3,
  },
  barSide: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  playerStrip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "#ffffff1f",
    backgroundColor: "#0a1a27d9",
  },
  stripText: { gap: 5 },
  barCentre: { flex: 1, minWidth: 0, alignItems: "center", gap: 2 },
  bottomCentre: {
    position: "absolute",
    alignSelf: "center",
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    zIndex: 3,
  },
  barStatus: { alignItems: "center", gap: 3 },
  groupInline: { color: "#9fc2d6", fontSize: 10, fontWeight: "700" },
  returnRail: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 3,
    paddingHorizontal: 6,
    gap: 6,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "#7692a777",
    boxShadow: "0 3px 6px #0000006b",
  },
  returnCount: {
    fontSize: 10,
    color: "#f8dda7",
    fontWeight: "800",
    fontVariant: ["tabular-nums"],
    marginLeft: 2,
  },
  pottedRow: { flexDirection: "row", alignItems: "center", gap: 3 },
  statusCorner: { position: "absolute", width: 154, gap: 3 },
  aimCorner: {
    position: "absolute",
    width: 154,
    alignItems: "center",
    gap: 6,
  },
  shotStatus: {
    color: "#97f6e5",
    fontSize: 12,
    fontWeight: "800",
    letterSpacing: 1.2,
  },
  coachLabel: {
    color: "#ffd98a",
    fontSize: 10,
    fontWeight: "700",
    letterSpacing: 0.4,
    marginTop: 2,
    maxWidth: 330,
  },
  codeInput: {
    marginTop: 10,
    borderWidth: 1,
    borderColor: "#ffffff2a",
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: "#f4f1e8",
    fontSize: 12,
  },
  replayPill: {
    marginLeft: 12,
    paddingHorizontal: 12,
    minHeight: 30,
    justifyContent: "center",
    borderRadius: 15,
    borderWidth: 1,
    borderColor: "#ffd05b88",
    backgroundColor: "#ffd05b1f",
  },
  replayPillText: {
    color: "#ffd05b",
    fontSize: 11,
    fontWeight: "800",
    letterSpacing: 1,
  },
  tableBadge: { color: "#708198", fontSize: 10, letterSpacing: 1 },
  root: { flex: 1, alignItems: "center", justifyContent: "center" },
  stage: { width: "100%", overflow: "hidden" },
  header: {
    position: "absolute",
    top: 24,
    left: 40,
    right: 40,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    zIndex: 3,
  },
  brand: { flexDirection: "row", gap: 10, alignItems: "center" },
  brandIcon: {
    width: 37,
    height: 37,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: C.gold,
    alignItems: "center",
    justifyContent: "center",
  },
  brandNumber: {
    fontSize: 24,
    color: C.ink,
    fontFamily: Platform.OS === "ios" ? "Georgia" : "serif",
  },
  wordmark: { fontSize: 17, fontWeight: "700", letterSpacing: 2, color: C.ink },
  brandDot: { fontSize: 11, color: C.muted },
  brandSub: { fontSize: 7, letterSpacing: 2.4, color: C.muted, marginTop: 5 },
  mode: { alignItems: "center", gap: 6 },
  modeLabel: { fontSize: 10, letterSpacing: 2.2, color: C.ink },
  modeDetail: { fontSize: 7, letterSpacing: 1.7, color: C.muted },
  liveDot: {
    width: 4,
    height: 4,
    borderRadius: 3,
    backgroundColor: C.gold,
    position: "absolute",
    left: -13,
    top: 3,
  },
  button: {
    minHeight: 44,
    minWidth: 44,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: "#ffffff1f",
    borderRadius: 22,
    flexDirection: "row",
    gap: 9,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#164565",
  },
  buttonText: {
    color: C.ink,
    fontSize: 10,
    fontWeight: "600",
    letterSpacing: 1.1,
  },
  selected: { borderColor: C.gold },
  tableHeading: {
    position: "absolute",
    top: 92,
    left: 0,
    right: 0,
    alignItems: "center",
    gap: 7,
  },
  title: {
    fontSize: 29,
    fontFamily: Platform.OS === "ios" ? "Georgia" : "serif",
    color: C.ink,
  },
  subtitle: { fontSize: 7, letterSpacing: 2.4, color: C.muted },
  canvas: { position: "absolute" },
  leftTools: {
    position: "absolute",
    left: 28,
    top: "40%",
    alignItems: "center",
  },
  spinButton: { alignItems: "center", gap: 8, marginBottom: 20 },
  toolLabel: { fontSize: 7, letterSpacing: 1.4, color: C.muted, marginTop: 6 },
  spinButtonFrame: {
    width: 50,
    height: 50,
    borderRadius: 25,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: "#ffffff1f",
    backgroundColor: "#0a1a27d9",
  },
  rightTools: { position: "absolute", right: 32, top: "34%" },
  powerColumn: { alignItems: "center", gap: 10 },
  eyebrow: { fontSize: 10, fontWeight: "600", letterSpacing: 2, color: C.gold },
  statHead: { flexDirection: "row", alignItems: "center", gap: 12 },
  ringBadge: {
    position: "absolute",
    bottom: -4,
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 8,
    backgroundColor: "#061420",
  },
  ringBadgeText: {
    fontSize: 11,
    fontWeight: "900",
    fontVariant: ["tabular-nums"],
  },
  statGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 12,
    marginTop: 18,
    marginBottom: 12,
  },
  stat: {
    minWidth: 118,
    flexGrow: 1,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 12,
    backgroundColor: "#0a1a27b3",
    borderWidth: 1,
    borderColor: "#ffffff14",
  },
  statValue: { color: "#fffdf3", fontSize: 18, fontWeight: "800" },
  statLabel: {
    color: "#bbe4f8",
    fontSize: 9,
    letterSpacing: 1.4,
    fontWeight: "700",
    marginTop: 2,
  },
  powerTrack: {
    width: 34,
    borderRadius: 17,
    borderWidth: 1,
    borderColor: "#ffffff30",
    backgroundColor: "#061420d9",
    overflow: "hidden",
  },
  powerCue: {
    position: "absolute",
    left: 11,
    width: 12,
    alignItems: "center",
  },
  powerTip: {
    width: 9,
    height: 5,
    borderTopLeftRadius: 4,
    borderTopRightRadius: 4,
    backgroundColor: "#4a8fd6",
  },
  powerFerrule: { width: 9, height: 6, backgroundColor: "#f6f1e4" },
  // The fill is clipped so the gradient keeps its colours as the bar grows.
  powerFillClip: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    overflow: "hidden",
    opacity: 0.85,
  },
  powerTick: {
    position: "absolute",
    left: 4,
    right: 4,
    height: 1,
    backgroundColor: "#ffffff22",
  },
  powerValue: {
    fontSize: 13,
    fontWeight: "800",
    color: C.gold,
    fontVariant: ["tabular-nums"],
  },
  controlCaption: {
    fontSize: 9,
    fontWeight: "700",
    letterSpacing: 1.6,
    color: "#bbe4f8",
  },
  tiny: {
    fontSize: 6,
    lineHeight: 10,
    letterSpacing: 1.2,
    color: C.muted,
    textAlign: "center",
  },
  bottom: {
    position: "absolute",
    bottom: 24,
    left: 40,
    right: 40,
    flexDirection: "row",
    alignItems: "flex-end",
    justifyContent: "space-between",
    gap: 10,
  },
  bottomLeft: { gap: 10 },
  bottomRight: { gap: 10, alignItems: "flex-end" },
  bottomNote: { fontSize: 7, letterSpacing: 0.9, color: C.muted },
  skinDot: {
    width: 12,
    height: 12,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: "#9da795",
  },
  chevron: { color: C.gold, fontSize: 17 },
  centerBottom: { alignItems: "center", gap: 9, flex: 1 },
  message: { color: "#bcc9bc", fontSize: 12, letterSpacing: 0.2 },
  wheel: {
    width: 38,
    height: 118,
    borderRadius: 19,
    overflow: "hidden",
    borderWidth: 1,
    borderColor: "#ffffff30",
    backgroundColor: "#0a1a27e6",
  },
  wheelRib: {
    position: "absolute",
    left: 7,
    right: 7,
    height: 2,
    borderRadius: 1,
    backgroundColor: "#ffffff40",
  },
  aimHelp: { fontSize: 6, color: "#6d8072", letterSpacing: 1.2 },
  pottedTray: {
    position: "absolute",
    right: 42,
    top: 106,
    flexDirection: "row",
    gap: 4,
  },
  miniBall: {
    width: 17,
    height: 17,
    borderRadius: 9,
    alignItems: "center",
    justifyContent: "center",
  },
  miniNumber: {
    fontSize: 10,
    color: "#161e18",
    backgroundColor: "#eeeddb",
    width: 10,
    height: 10,
    borderRadius: 5,
    textAlign: "center",
  },
  scrim: {
    flex: 1,
    backgroundColor: "#050a0799",
    justifyContent: "center",
    alignItems: "center",
    padding: 16,
  },
  panel: {
    backgroundColor: C.panel,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "#3b483b",
    padding: 16,
    width: "100%",
    maxWidth: 320,
  },
  panelTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 12,
  },
  close: { color: C.ink, fontSize: 22 },
  panelTitle: {
    fontFamily: Platform.OS === "ios" ? "Georgia" : "serif",
    color: C.ink,
    fontSize: 20,
    marginBottom: 6,
  },
  description: { fontSize: 12, lineHeight: 20, color: C.muted },
  skinList: { flexDirection: "row", gap: 12, marginTop: 24 },
  skinCard: {
    flex: 1,
    borderRadius: 9,
    padding: 10,
    borderWidth: 1,
    borderColor: C.line,
  },
  skinPreview: {
    height: 85,
    padding: 9,
    borderRadius: 5,
    borderWidth: 1,
    marginBottom: 15,
  },
  skinCloth: { flex: 1, borderRadius: 3 },
  previewPocket: {
    position: "absolute",
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: "#040907",
  },
  skinName: {
    color: C.ink,
    fontSize: 15,
    fontFamily: Platform.OS === "ios" ? "Georgia" : "serif",
  },
  skinCaption: { fontSize: 6, letterSpacing: 1.1, color: C.gold, marginTop: 8 },
  drills: { marginVertical: 10 },
  drill: {
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: C.line,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  drillName: { fontSize: 14, color: C.ink, marginBottom: 2 },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: 10, marginTop: 12 },
  spinPanel: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingVertical: 16,
    gap: 20,
  },
  diagnostics: { marginTop: 24, gap: 8 },
  rotate: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: C.bg,
    alignItems: "center",
    justifyContent: "center",
    gap: 15,
  },
  error: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 25,
  },
});
