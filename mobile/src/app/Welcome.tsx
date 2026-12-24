import React, { useMemo, useState } from "react";
import {
  Image,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import Feather from "@expo/vector-icons/Feather";
import { api, flag, Player } from "./api";
import { AVATAR_COUNT, Avatar } from "./avatar";
import { Press, Enter, Tap } from "./motion";
import { celebrate } from "./feedback";
import { redeemInvite } from "./Invite";

/** Flag picks: the phone's own region first, then a spread of the world. */
const COUNTRIES = (() => {
  let region = "";
  try {
    region =
      /[-_]([A-Z]{2})\b/.exec(
        Intl.DateTimeFormat().resolvedOptions().locale,
      )?.[1] || "";
  } catch {}
  const world = ["US", "GB", "IN", "BR", "MX", "DE", "FR", "TR", "PH", "ID"];
  return [region, ...world.filter((c) => c !== region)]
    .filter(Boolean)
    .slice(0, 10);
})();
const FIRST = [
  "Silk",
  "Chalk",
  "Bank",
  "Top",
  "Kiss",
  "Rail",
  "Golden",
  "Swift",
];
const SECOND = [
  "Cue",
  "Ace",
  "Shot",
  "Spin",
  "Break",
  "Pocket",
  "Eight",
  "Hustler",
];
const suggest = () =>
  FIRST[Math.floor(Math.random() * FIRST.length)] +
  SECOND[Math.floor(Math.random() * SECOND.length)] +
  Math.floor(10 + Math.random() * 89);

/**
 * First thing a new player sees: a name, a flag and a face, because online opponents see all
 * three. Every field has a sensible default, so "Let's play" works on the first tap.
 */
export default function Welcome({
  player,
  visible,
  onDone,
}: {
  player: Player;
  visible: boolean;
  onDone: (p: Player | null) => void;
}) {
  const ideas = useMemo(() => [suggest(), suggest(), suggest()], []);
  const [name, setName] = useState(ideas[0]);
  const [country, setCountry] = useState(player.country || "");
  const [avatar, setAvatar] = useState(player.avatar || 0);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState("");
  const save = async () => {
    setBusy(true);
    setError("");
    try {
      let p = await api<Player>("/me", "PATCH", {
        name: name.trim(),
        country,
        avatar,
      });
      if (code.length === 6) p = (await redeemInvite(code)).player;
      celebrate();
      onDone(p);
    } catch (e) {
      setError(
        (e as Error).message.includes("check")
          ? "Use 2–24 letters, numbers or spaces."
          : (e as Error).message,
      );
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      supportedOrientations={["landscape"]}
      transparent
      visible={visible}
      animationType="fade"
      onRequestClose={() => onDone(null)}
    >
      <View style={s.scrim}>
        <Enter style={s.card}>
          <ScrollView contentContainerStyle={s.inner}>
            <View style={s.head}>
              <View>
                <Text style={s.eyebrow}>WELCOME TO THE CLUB</Text>
                <Text style={s.title}>Who's at the table?</Text>
              </View>
              <Tap
                accessibilityRole="button"
                accessibilityLabel="Skip for now"
                onPress={() => onDone(null)}
                style={s.skip}
              >
                <Text style={s.skipText}>Skip</Text>
              </Tap>
            </View>
            <View style={s.columns}>
              <View style={{ flex: 1, gap: 8 }}>
                <Text style={s.label}>YOUR NAME · RIVALS SEE THIS</Text>
                <TextInput
                  accessibilityLabel="Player name"
                  value={name}
                  onChangeText={setName}
                  maxLength={24}
                  autoCorrect={false}
                  style={s.input}
                />
                <View style={s.chips}>
                  {ideas.map((idea) => (
                    <Tap
                      key={idea}
                      accessibilityRole="button"
                      accessibilityLabel={`Use the name ${idea}`}
                      onPress={() => setName(idea)}
                      style={[s.chip, name === idea && s.chipOn]}
                    >
                      <Text style={[s.chipText, name === idea && s.chipTextOn]}>
                        {idea}
                      </Text>
                    </Tap>
                  ))}
                </View>
                <Text style={s.label}>PLAY FOR YOUR FLAG</Text>
                <View style={s.chips}>
                  {COUNTRIES.map((c) => (
                    <Tap
                      key={c}
                      accessibilityRole="button"
                      accessibilityLabel={`Country ${c}`}
                      accessibilityState={{ selected: country === c }}
                      onPress={() => setCountry(country === c ? "" : c)}
                      style={[s.flag, country === c && s.chipOn]}
                    >
                      <Text style={s.flagText}>{flag(c)}</Text>
                    </Tap>
                  ))}
                  <TextInput
                    accessibilityLabel="Other country code"
                    value={COUNTRIES.includes(country) ? "" : country}
                    onChangeText={(v) =>
                      setCountry(
                        v
                          .toUpperCase()
                          .replace(/[^A-Z]/g, "")
                          .slice(0, 2),
                      )
                    }
                    placeholder="Other"
                    placeholderTextColor="#5d7a8d"
                    autoCapitalize="characters"
                    maxLength={2}
                    style={s.other}
                  />
                </View>
              </View>
              <View style={{ alignItems: "center", gap: 8 }}>
                <Text style={s.label}>FRIEND'S INVITE CODE</Text>
                <TextInput
                  accessibilityLabel="Friend's invite code, optional"
                  value={code}
                  onChangeText={(v) =>
                    setCode(
                      v
                        .toUpperCase()
                        .replace(/[^A-Z0-9]/g, "")
                        .slice(0, 6),
                    )
                  }
                  placeholder="Optional"
                  placeholderTextColor="#5d7a8d"
                  autoCapitalize="characters"
                  autoCorrect={false}
                  style={[
                    s.input,
                    { width: 150, textAlign: "center", letterSpacing: 3 },
                  ]}
                />
                <Text style={s.label}>YOUR LOOK</Text>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  style={{ width: 232, flexGrow: 0 }}
                  contentContainerStyle={{ gap: 10, paddingHorizontal: 4 }}
                >
                  {Array.from({ length: AVATAR_COUNT }, (_, i) => (
                    <Tap
                      key={i}
                      accessibilityRole="button"
                      accessibilityLabel={`Avatar ${i + 1}`}
                      accessibilityState={{ selected: avatar === i }}
                      onPress={() => setAvatar(i)}
                      style={[
                        s.face,
                        avatar === i && { borderColor: "#ffd05b" },
                      ]}
                    >
                      <Avatar id={i} size={62} />
                    </Tap>
                  ))}
                </ScrollView>
              </View>
            </View>
            {!!error && (
              <Text accessibilityRole="alert" style={s.error}>
                {error}
              </Text>
            )}
            <Press
              accessibilityRole="button"
              accessibilityLabel="Save and play"
              disabled={busy || name.trim().length < 2}
              onPress={save}
              style={[
                s.primary,
                (busy || name.trim().length < 2) && { opacity: 0.5 },
              ]}
            >
              <Text style={s.primaryText}>
                {busy ? "Saving…" : "Let's play"}
              </Text>
              <Feather name="arrow-right" size={18} color="#10233a" />
            </Press>
          </ScrollView>
        </Enter>
      </View>
    </Modal>
  );
}
const s = StyleSheet.create({
  scrim: {
    flex: 1,
    backgroundColor: "#02070dd9",
    alignItems: "center",
    justifyContent: "center",
    padding: 14,
  },
  card: {
    width: "100%",
    maxWidth: 620,
    maxHeight: "96%",
    borderRadius: 20,
    borderWidth: 1,
    borderColor: "#ffffff26",
    backgroundColor: "#061523f7",
  },
  inner: { padding: 18, gap: 10 },
  head: { flexDirection: "row", justifyContent: "space-between" },
  eyebrow: {
    color: "#ffd05b",
    fontSize: 11,
    fontWeight: "900",
    letterSpacing: 2,
  },
  title: { color: "#fffdf3", fontSize: 22, fontWeight: "900", marginTop: 2 },
  skip: { padding: 8 },
  skipText: { color: "#8fa8bb", fontSize: 13, fontWeight: "700" },
  columns: { flexDirection: "row", gap: 18 },
  label: {
    color: "#8fa8bb",
    fontSize: 10,
    fontWeight: "800",
    letterSpacing: 1.2,
  },
  input: {
    height: 44,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "#ffd05b66",
    backgroundColor: "#0d2536",
    color: "#fffdf3",
    fontSize: 16,
    fontWeight: "800",
    paddingHorizontal: 12,
  },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  chip: {
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "#ffffff24",
    backgroundColor: "#0a1f2e",
  },
  chipOn: { borderColor: "#ffd05b", backgroundColor: "#ffd05b22" },
  chipText: { color: "#cfe0ee", fontSize: 12, fontWeight: "700" },
  chipTextOn: { color: "#ffe9a8" },
  flag: {
    width: 38,
    height: 32,
    borderRadius: 9,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: "#ffffff24",
    backgroundColor: "#0a1f2e",
  },
  flagText: { fontSize: 18 },
  other: {
    width: 64,
    height: 32,
    // Android pads a text box by default, which cut this one's text in half.
    paddingVertical: 0,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: "#ffffff24",
    color: "#fffdf3",
    textAlign: "center",
    fontWeight: "800",
  },
  face: {
    borderRadius: 34,
    borderWidth: 3,
    borderColor: "#ffffff26",
  },
  faceImage: { width: 62, height: 62, borderRadius: 31 },
  error: { color: "#ffb6b6", fontSize: 12 },
  primary: {
    minHeight: 46,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    borderRadius: 12,
    backgroundColor: "#ffd05b",
    marginTop: 4,
  },
  primaryText: { color: "#10233a", fontSize: 16, fontWeight: "900" },
});
