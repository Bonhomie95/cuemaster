import React, { useState, useSyncExternalStore } from "react";
import {
  View,
  Text,
  Image,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
} from "react-native";
import { Player, Venue, lockOf } from "./api";
import { venueArt } from "./art";
import { Press, Enter, Tap } from "./motion";
import { online } from "../game/online";
import { RULES } from "../game/progress";
export type VenueMode = "online" | "friend" | "cpu" | "local";
const MODES: { id: VenueMode; label: string; a11y: string }[] = [
  { id: "online", label: "Online", a11y: "Play a player online" },
  { id: "friend", label: "Friend", a11y: "Play a friend with a room code" },
  { id: "cpu", label: "Vs Computer", a11y: "Play a computer rival" },
  { id: "local", label: "Pass & play", a11y: "Pass and play on one device" },
];
export default function MatchVenues({
  venues,
  player,
  busy,
  onEnter,
  onJoin,
  onClose,
  initialMode = "online",
}: {
  venues: Venue[];
  player: Player;
  busy: boolean;
  onEnter: (v: Venue, mode: VenueMode) => void;
  onJoin: () => void;
  onClose: () => void;
  initialMode?: VenueMode;
}) {
  useSyncExternalStore(online.subscribe, online.snapshot);
  const [mode, setMode] = useState<VenueMode>(initialMode);
  // Landscape-locked, but the window can still report portrait numbers on device, which left
  // the venue cards taller than the screen. Derive the short edge rather than trusting height.
  const win = useWindowDimensions();
  const shortEdge = Math.min(win.width, win.height);
  const compact = shortEdge < 520;
  return (
    <View style={s.root}>
      <View style={s.head}>
        <View style={{ flexShrink: 1 }}>
          <Text style={[s.title, compact && { fontSize: 18 }]}>
            Choose your venue
          </Text>
          {!compact && (
            <Text style={s.copy}>
              {mode === "local"
                ? "Pass & play · two players"
                : mode === "cpu"
                  ? "A house player run by the game"
                  : mode === "friend"
                    ? "Open a private table and share the code"
                    : online.online > 1
                      ? `${online.online.toLocaleString()} players online`
                      : "Online head-to-head"}
            </Text>
          )}
        </View>
        <View style={s.headTools}>
          {MODES.map((m) => (
            <Tap
              key={m.id}
              accessibilityRole="button"
              accessibilityLabel={m.a11y}
              accessibilityState={{ selected: mode === m.id }}
              onPress={() => setMode(m.id)}
              style={[
                s.button,
                mode === m.id ? s.primary : s.quiet,
                { paddingVertical: 9, paddingHorizontal: 13, minHeight: 38 },
              ]}
            >
              <Text
                style={[s.buttonText, mode !== m.id && { color: "#cfe0ee" }]}
              >
                {m.label}
              </Text>
            </Tap>
          ))}
          {mode === "friend" && (
            <Tap
              accessibilityRole="button"
              accessibilityLabel="Join a friend's table with a code"
              onPress={onJoin}
              style={[
                s.button,
                s.join,
                { paddingVertical: 9, paddingHorizontal: 13, minHeight: 38 },
              ]}
            >
              <Text style={[s.buttonText, { color: "#10233a" }]}>
                Join with code
              </Text>
            </Tap>
          )}
        </View>
        <Tap
          accessibilityRole="button"
          accessibilityLabel="Close venues"
          onPress={onClose}
          style={s.close}
        >
          <Text style={s.title}>×</Text>
        </Tap>
      </View>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={{ flex: 1, minHeight: 0 }}
        contentContainerStyle={s.rail}
      >
        {venues.map((v, i) => {
          const lock = lockOf(player, v);
          const wins = player.venueWins?.[v.id] || 0,
            goal = venues[i + 1]?.wins || 0;
          return (
            <Enter key={v.id} index={i} style={s.card}>
              <Image
                source={venueArt[v.id]}
                style={[s.art, { height: compact ? 74 : 120 }]}
                resizeMode="cover"
              />
              {/* The house rule, on the picture so the card keeps its height. */}
              {!!v.rules && RULES[v.rules] && (
                <Text style={s.ruleTag}>
                  {RULES[v.rules].name.toUpperCase()}
                </Text>
              )}
              <Text style={s.name}>{v.name}</Text>
              <Text style={s.copy}>{v.subtitle}</Text>
              <View style={{ marginTop: "auto", gap: 6, paddingVertical: 8 }}>
                <View
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "space-between",
                  }}
                >
                  <Text style={s.venueWins}>
                    {wins} {wins === 1 ? "win" : "wins"}
                  </Text>
                  <Text
                    style={{
                      color: "#bbd9ec",
                      fontWeight: "700",
                      fontSize: 11,
                    }}
                  >
                    {goal
                      ? Math.min(wins, goal) +
                        " / " +
                        goal +
                        " · " +
                        venues[i + 1].name
                      : "Final city"}
                  </Text>
                </View>
                {goal > 0 && (
                  <View style={{ flexDirection: "row", gap: 3 }}>
                    {Array.from({ length: goal }, (_, k) => (
                      <View
                        key={k}
                        style={{
                          height: 5,
                          flex: 1,
                          borderRadius: 3,
                          backgroundColor: k < wins ? "#32efbf" : "#385264",
                        }}
                      />
                    ))}
                  </View>
                )}
              </View>
              <Press
                accessibilityRole="button"
                accessibilityLabel={
                  lock ? `${v.name} is locked. ${lock}` : "Enter " + v.name
                }
                disabled={busy || !!lock}
                onPress={() => onEnter(v, mode)}
                style={[
                  s.button,
                  lock ? s.quiet : s.primary,
                  busy && { opacity: 0.5 },
                ]}
              >
                <Text style={[s.buttonText, lock && { color: "#9fb6c7" }]}>
                  {lock
                    ? lock
                    : busy
                      ? "Starting…"
                      : mode === "online"
                        ? "Find opponent"
                        : mode === "friend"
                          ? "Invite a friend"
                          : mode === "cpu"
                            ? "Play a rival"
                            : "Enter match"}
                </Text>
              </Press>
            </Enter>
          );
        })}
      </ScrollView>
    </View>
  );
}
const s = StyleSheet.create({
  root: { flex: 1, minHeight: 0, paddingVertical: 12 },
  ruleTag: {
    position: "absolute",
    top: 18,
    left: 18,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 8,
    overflow: "hidden",
    backgroundColor: "#0b1a2ad9",
    color: "#ffd05b",
    fontSize: 9,
    fontWeight: "800",
    letterSpacing: 1,
  },
  head: {
    flexDirection: "row",
    justifyContent: "space-between",
    paddingHorizontal: 24,
    alignItems: "center",
    gap: 12,
  },
  headTools: {
    flexDirection: "row",
    gap: 10,
    marginLeft: "auto",
    flexWrap: "wrap",
  },
  title: { fontSize: 22, fontWeight: "600", color: "#f2efe3" },
  copy: { fontSize: 11, color: "#b8c6bc", marginTop: 5 },
  close: { padding: 12 },
  rail: { padding: 10, gap: 14, alignItems: "stretch" },
  card: {
    width: 220,
    alignSelf: "stretch",
    justifyContent: "flex-start",
    padding: 12,
    backgroundColor: "#04121def",
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "#ffffff1c",
    shadowColor: "#000",
    shadowOpacity: 0.5,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 8 },
    elevation: 8,
  },
  art: { width: "100%", borderRadius: 7, flexShrink: 1, minHeight: 40 },
  name: { fontSize: 17, fontWeight: "600", color: "#f2efe3", marginTop: 8 },
  venueWins: { fontSize: 13, fontWeight: "800", color: "#56f5cd" },
  join: { backgroundColor: "#24dbb3", borderColor: "#7ff0d6" },
  button: {
    minHeight: 44,
    justifyContent: "center",
    padding: 12,
    borderRadius: 11,
    borderWidth: 1,
  },
  primary: { backgroundColor: "#e1c18a", borderColor: "#ffd9a5" },
  quiet: { backgroundColor: "#0a1f2edd", borderColor: "#ffffff24" },
  buttonText: {
    fontSize: 12,
    fontWeight: "600",
    textAlign: "center",
    color: "#19281f",
  },
  note: {
    fontSize: 10,
    color: "#b8c6bc",
    paddingHorizontal: 24,
    lineHeight: 15,
  },
});
