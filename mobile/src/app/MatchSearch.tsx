import React, {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  View,
  Text,
  StyleSheet,
  Animated,
  Easing,
  TextInput,
  Share,
} from "react-native";
import Feather from "@expo/vector-icons/Feather";
import { StatusBar } from "expo-status-bar";
import { API, Player, Venue, coinsShort, flag } from "./api";
import { venueArt } from "./art";
import { Avatar } from "./avatar";
import { Press, Pulse, Enter } from "./motion";
import { sfx } from "./sound";
import { online } from "../game/online";

export type SearchKind = "queue" | "host" | "join";

/**
 * Finding an opponent. The server pairs the first two players waiting at a venue and, when
 * nobody arrives inside a few seconds, seats one of the club's regulars, so a search always
 * ends in a match.
 */
export default function MatchSearch({
  venue,
  player,
  kind,
  code: invited = "",
  onCancel,
}: {
  venue: Venue | null;
  player: Player;
  kind: SearchKind;
  /** A code from an invite link: joined straight away. */
  code?: string;
  onCancel: () => void;
}) {
  useSyncExternalStore(online.subscribe, online.snapshot);
  const [code, setCode] = useState(invited);
  // The two seats slide in from the sides, VS lands between them, and the backdrop drifts.
  const arrive = useRef(new Animated.Value(0)).current;
  const drift = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.spring(arrive, {
      toValue: 1,
      useNativeDriver: true,
      speed: 9,
      bounciness: 6,
    }).start();
    const pan = Animated.loop(
      Animated.sequence([
        Animated.timing(drift, {
          toValue: 1,
          duration: 9000,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
        Animated.timing(drift, {
          toValue: 0,
          duration: 9000,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
      ]),
    );
    pan.start();
    if (venue && kind === "queue")
      online.queue(venue.id).catch((e) => {
        online.error = e.message;
      });
    if (venue && kind === "host")
      online.createRoom(venue.id).catch((e) => {
        online.error = e.message;
      });
    if (kind === "join" && invited.length === 5)
      online.join(invited).catch((e) => {
        online.error = e.message;
      });
    return () => pan.stop();
  }, [venue?.id, kind]);
  const waiting =
    online.status === "queued" ||
    online.status === "room" ||
    online.status === "connecting";
  // A soft sonar ping with every sweep of the rings (silent when sound is off). No clock: a
  // search ends in a match within seconds, and counting them only made the wait feel longer.
  useEffect(() => {
    if (!waiting) return;
    const ping = setInterval(() => sfx("search", 0.45), SWEEP_MS);
    return () => clearInterval(ping);
  }, [waiting]);
  const slide = (from: number) => ({
    opacity: arrive,
    transform: [
      {
        translateX: arrive.interpolate({
          inputRange: [0, 1],
          outputRange: [from, 0],
        }),
      },
    ],
  });
  const joinRoom = () => {
    if (code.length !== 5 || online.status === "connecting") return;
    void online.join(code).catch((e) => {
      online.error = e.message;
    });
  };
  return (
    <View style={s.root}>
      <StatusBar hidden />
      {venue && (
        <Animated.Image
          source={venueArt[venue.id]}
          style={[
            StyleSheet.absoluteFill,
            s.backdrop,
            {
              transform: [
                {
                  scale: drift.interpolate({
                    inputRange: [0, 1],
                    outputRange: [1.04, 1.12],
                  }),
                },
                {
                  translateX: drift.interpolate({
                    inputRange: [0, 1],
                    outputRange: [-14, 14],
                  }),
                },
              ],
            },
          ]}
          blurRadius={10}
        />
      )}
      <View style={s.scrim} />
      <Enter from={-8}>
        <Text style={s.eyebrow}>
          {kind === "join"
            ? "JOIN A FRIEND"
            : kind === "host"
              ? "PRIVATE TABLE"
              : "FINDING AN OPPONENT"}
        </Text>
      </Enter>
      {venue && (
        <Enter index={1} from={-8}>
          <Text style={s.title}>
            {venue.name}
            {venue.stake ? ` · ◉ ${coinsShort(venue.stake * 2)}` : ""}
          </Text>
        </Enter>
      )}
      {kind === "join" ? (
        <Enter style={s.joinBox}>
          <Text style={s.copy}>Enter your friend's code.</Text>
          <TextInput
            accessibilityLabel="Room code"
            value={code}
            onChangeText={(v) =>
              setCode(
                v
                  .toUpperCase()
                  .replace(/[^A-Z0-9]/g, "")
                  .slice(0, 5),
              )
            }
            autoCapitalize="characters"
            autoCorrect={false}
            placeholder="ABCDE"
            placeholderTextColor="#4e6a7d"
            returnKeyType="go"
            onSubmitEditing={joinRoom}
            style={s.codeInput}
          />
          <Press
            accessibilityRole="button"
            accessibilityLabel="Join room"
            disabled={code.length !== 5 || online.status === "connecting"}
            onPress={joinRoom}
            style={[s.primary, code.length !== 5 && { opacity: 0.45 }]}
          >
            <Feather name="log-in" size={16} color="#10233a" />
            <Text style={s.primaryText}>Join table</Text>
          </Press>
        </Enter>
      ) : (
        <View style={s.duel}>
          <Animated.View style={[s.player, slide(-220)]}>
            <Avatar id={player.avatar} size={72} mine style={s.avatar} />
            <Text style={s.name} numberOfLines={1}>
              {player.name}
            </Text>
            <Text style={s.copy}>
              LV {player.level} · {player.trophies || 0} trophies
            </Text>
          </Animated.View>
          <Animated.View
            style={[
              s.centre,
              {
                opacity: arrive,
                transform: [
                  {
                    scale: arrive.interpolate({
                      inputRange: [0, 1],
                      outputRange: [2.2, 1],
                    }),
                  },
                ],
              },
            ]}
          >
            <Pulse>
              <Text style={s.vs}>VS</Text>
            </Pulse>
          </Animated.View>
          {kind === "host" && online.roomCode ? (
            <Enter style={s.codeCard}>
              <Text style={s.copy}>Room code</Text>
              <View
                style={s.codeRow}
                accessible
                accessibilityLabel={`Room code ${online.roomCode}`}
              >
                {online.roomCode.split("").map((c, i) => (
                  <View key={i} style={s.codeCell}>
                    <Text style={s.codeChar}>{c}</Text>
                  </View>
                ))}
              </View>
              <Press
                accessibilityRole="button"
                accessibilityLabel="Share room code"
                onPress={() =>
                  void Share.share({
                    message: `Play me at CueMaster! Tap to join my table: ${API}/join/${online.roomCode} (code ${online.roomCode})`,
                  }).catch(() => {})
                }
                style={s.share}
              >
                <Feather name="share-2" size={14} color="#10233a" />
                <Text style={s.primaryText}>Share invite</Text>
              </Press>
            </Enter>
          ) : (
            <Animated.View style={[s.player, slide(220)]}>
              <View style={s.seat}>
                {waiting && <Sonar />}
                {kind === "queue" ? (
                  <Scan />
                ) : (
                  <Pulse style={[s.avatar, s.unknown]}>
                    <Text style={s.question}>?</Text>
                  </Pulse>
                )}
              </View>
              <Text style={s.name}>
                {kind === "host" ? "Your friend" : "Opponent"}
              </Text>
              <Text style={s.copy}>
                {kind === "host" ? "Opening a table…" : "Searching…"}
              </Text>
            </Animated.View>
          )}
        </View>
      )}
      <Text accessibilityLiveRegion="polite" style={s.status}>
        {online.error ||
          (online.status === "connecting"
            ? "Connecting…"
            : online.status === "room"
              ? "Waiting for your friend to join"
              : online.status === "queued"
                ? online.online > 1
                  ? `${online.online.toLocaleString()} players online`
                  : ""
                : "")}
      </Text>
      <View style={s.actions}>
        <Press
          accessibilityRole="button"
          accessibilityLabel={waiting ? "Cancel search" : "Back to venues"}
          onPress={() => {
            online.cancel();
            onCancel();
          }}
          style={s.cancel}
        >
          <Text style={s.cancelText}>{waiting ? "Cancel" : "Back"}</Text>
        </Press>
      </View>
    </View>
  );
}
const SWEEP_MS = 2000;
/** Rings sweeping out from the empty seat, one every third of a sweep. */
function Sonar() {
  const rings = useRef([0, 1, 2].map(() => new Animated.Value(0))).current;
  useEffect(() => {
    const loops = rings.map((v) =>
      Animated.loop(
        Animated.timing(v, {
          toValue: 1,
          duration: SWEEP_MS,
          easing: Easing.out(Easing.quad),
          useNativeDriver: true,
        }),
      ),
    );
    const starts = loops.map((loop, i) =>
      setTimeout(() => loop.start(), (i * SWEEP_MS) / 3),
    );
    return () => {
      starts.forEach(clearTimeout);
      loops.forEach((loop) => loop.stop());
    };
  }, [rings]);
  return (
    <>
      {rings.map((v, i) => (
        <Animated.View
          key={i}
          pointerEvents="none"
          style={[
            s.sonar,
            {
              opacity: v.interpolate({
                inputRange: [0, 0.15, 1],
                outputRange: [0, 0.55, 0],
              }),
              transform: [
                {
                  scale: v.interpolate({
                    inputRange: [0, 1],
                    outputRange: [1, 2.3],
                  }),
                },
              ],
            },
          ]}
        />
      ))}
    </>
  );
}
/** Where rivals come from: the flags flick past in the empty seat while the club looks. */
const FLAGS = "NG GH KE ZA EG US GB IN AE FR BR JP DE IT ES TR"
  .split(" ")
  .map(flag);
function Scan() {
  const [n, setN] = useState(() => Math.floor(Math.random() * FLAGS.length));
  useEffect(() => {
    const flick = setInterval(() => setN((i) => (i + 1) % FLAGS.length), 160);
    return () => clearInterval(flick);
  }, []);
  return (
    <View style={[s.avatar, s.unknown]}>
      <Text style={s.scanFlag}>{FLAGS[n]}</Text>
    </View>
  );
}
const s = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: "#081e30",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    padding: 18,
  },
  backdrop: { width: "100%", height: "100%", opacity: 0.35 },
  scrim: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: "#04101acc",
  },
  eyebrow: {
    color: "#ffd05b",
    fontSize: 12,
    fontWeight: "800",
    letterSpacing: 2.4,
  },
  title: { color: "#f4f5eb", fontSize: 18, fontWeight: "800" },
  duel: {
    flexDirection: "row",
    alignItems: "center",
    gap: 28,
    marginVertical: 6,
  },
  player: { width: 170, alignItems: "center", gap: 6 },
  centre: { alignItems: "center", gap: 6, width: 70 },
  avatar: {
    width: 72,
    height: 72,
    borderRadius: 36,
    borderWidth: 2,
    borderColor: "#24dbb3",
  },
  unknown: {
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#13324a",
    borderColor: "#ffd05b",
  },
  question: { fontSize: 28, color: "#ffd05b", fontWeight: "900" },
  name: { fontSize: 15, color: "#f0f4f8", fontWeight: "800", maxWidth: 160 },
  copy: { fontSize: 11, color: "#a9c4d6", textAlign: "center" },
  vs: { color: "#fffdf3", fontSize: 24, fontWeight: "900", letterSpacing: 2 },
  seat: {
    width: 72,
    height: 72,
    alignItems: "center",
    justifyContent: "center",
  },
  sonar: {
    position: "absolute",
    width: 72,
    height: 72,
    borderRadius: 36,
    borderWidth: 2,
    borderColor: "#ffd05b",
  },
  scanFlag: { fontSize: 34 },
  status: {
    fontSize: 13,
    color: "#eff6fc",
    textAlign: "center",
    maxWidth: 460,
    minHeight: 18,
  },
  actions: { flexDirection: "row", gap: 12, alignItems: "center" },
  primary: {
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 18,
    borderRadius: 12,
    backgroundColor: "#eac183",
    borderWidth: 1,
    borderColor: "#ffd9a5",
  },
  primaryText: { color: "#10233a", fontSize: 13, fontWeight: "900" },
  cancel: {
    minHeight: 44,
    justifyContent: "center",
    paddingHorizontal: 30,
    borderWidth: 1,
    borderColor: "#ffffff33",
    borderRadius: 22,
  },
  cancelText: { color: "#f0f4f8", fontSize: 14, fontWeight: "700" },
  codeCard: {
    width: 220,
    alignItems: "center",
    gap: 8,
    padding: 12,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "#ffd05b55",
    backgroundColor: "#04121def",
  },
  codeRow: { flexDirection: "row", gap: 6 },
  codeCell: {
    width: 32,
    height: 40,
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#0d2536",
    borderWidth: 1,
    borderColor: "#ffffff26",
  },
  codeChar: { color: "#ffd05b", fontSize: 22, fontWeight: "900" },
  share: {
    minHeight: 38,
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    paddingHorizontal: 14,
    borderRadius: 10,
    backgroundColor: "#24dbb3",
  },
  joinBox: { alignItems: "center", gap: 12, marginVertical: 8 },
  codeInput: {
    width: 220,
    height: 54,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#ffd05b88",
    backgroundColor: "#0d2536",
    color: "#ffd05b",
    fontSize: 28,
    fontWeight: "900",
    letterSpacing: 10,
    textAlign: "center",
  },
});
