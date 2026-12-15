import React, { useEffect, useState } from "react";
import {
  Image,
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from "react-native";
import Feather from "@expo/vector-icons/Feather";
import { LinearGradient } from "expo-linear-gradient";
import { api, Player } from "./api";
import { showRewardedVideo, untilGranted, useVideo } from "./ads";
import { celebrate } from "./feedback";
import { forget, remind } from "./notify";
import { crateReminder } from "./crateReminder";
import { sfx } from "./sound";
import { Press, Enter, CountUp, Pulse, CrateBurst } from "./motion";
import { icons } from "./art";

type Crate = {
  id: string;
  tier: string;
  name: string;
  hours: number;
  unlocking: boolean;
  readyAt: string | null;
  ready: boolean;
  hoursOff: number;
  /** Videos this crate can still take; each takes an hour off. */
  videosLeft: number;
  rubyCost: number;
};
const TIER: Record<string, string> = {
  practice: "#c8834a",
  club: "#24dbb3",
  silver: "#9fb6c7",
  gold: "#ffb82e",
  champion: "#b98cff",
  master: "#ff5f6d",
};
const tint = (tier: string) => TIER[tier] || "#7f96a8";

/**
 * A crate's `ready` flag is true only as of the moment the server answered. The screen ticks
 * every second, so once the countdown runs out the crate becomes openable here too — otherwise
 * a player who waits out the last minute is still asked for rubies until they reload.
 */
const isReady = (crate: Crate, now: number) =>
  crate.ready || (!!crate.readyAt && new Date(crate.readyAt).getTime() <= now);

/** Whole units only: a crate that says "3h left" and opens at 2h 59m looks broken. */
function countdown(readyAt: string | null, now: number) {
  if (!readyAt) return "";
  const ms = new Date(readyAt).getTime() - now;
  if (ms <= 0) return "Ready";
  const h = Math.floor(ms / 3600000),
    m = Math.floor((ms % 3600000) / 60000),
    s = Math.floor((ms % 60000) / 1000);
  return h ? `${h}h ${m}m` : m ? `${m}m ${s}s` : `${s}s`;
}

/** One ruby per started hour still to run, counted down live (the server charges the same). */
const rubyCost = (crate: Crate, now: number) =>
  crate.readyAt
    ? Math.max(
        1,
        Math.ceil((new Date(crate.readyAt).getTime() - now) / 3600000),
      )
    : crate.rubyCost;

function Button({
  label,
  icon,
  onPress,
  primary = false,
  disabled = false,
}: {
  label: string;
  icon?: React.ComponentProps<typeof Feather>["name"];
  onPress: () => void;
  primary?: boolean;
  disabled?: boolean;
}) {
  return (
    <Press
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[
        s.button,
        primary && !disabled ? s.primary : s.ghost,
        disabled && { opacity: 0.45 },
      ]}
    >
      {!!icon && (
        <Feather
          name={icon}
          size={14}
          color={primary && !disabled ? "#10233a" : "#cfe0ee"}
        />
      )}
      <Text
        style={[s.buttonText, primary && !disabled && { color: "#10233a" }]}
      >
        {label}
      </Text>
    </Press>
  );
}

export default function Rewards({
  player,
  onClose,
  backLabel = "Back to profile",
  onPlayer,
  onShop,
}: {
  player: Player;
  onClose: () => void;
  backLabel?: string;
  onPlayer: (p: Player) => void;
  /** The ruby shop, when this platform sells rubies. */
  onShop?: () => void;
}) {
  const [data, setData] = useState<any>(null),
    [loading, setLoading] = useState(true),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [opened, setOpened] = useState<any>(null),
    // -1 while the crate is still shut; then each prize alone, one tap at a time; then all.
    [step, setStep] = useState(-1),
    [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  // An opened crate's prizes, dealt one at a time. The art fits a short landscape screen.
  const window = useWindowDimensions(),
    art = Math.min(
      150,
      Math.round(Math.min(window.width, window.height) * 0.3),
    );
  const prizes = [
    {
      key: "coins",
      art: icons.coins[3],
      value: (opened?.reward?.coins || 0) as number,
      label: "coins",
    },
    ...(opened?.reward?.rubies
      ? [
          {
            key: "rubies",
            art: icons.rubies[3],
            value: opened.reward.rubies as number,
            label: opened.reward.rubies === 1 ? "ruby" : "rubies",
          },
        ]
      : []),
  ];
  const spotlight = step >= 0 && step < prizes.length;
  async function load() {
    setData(await api("/me/crates"));
  }
  // The crate reminder follows every crate list the server sends: a video moves it, opening the
  // crate clears it. Permission is only asked when an unlock starts.
  useEffect(() => {
    if (!data) return;
    const r = crateReminder(data.crates);
    if (r) void remind("crate", r.at, r.title, r.body, false);
    else void forget("crate");
  }, [data]);
  useEffect(() => {
    let active = true;
    load()
      .catch((e) => active && setError(e.message))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, []);
  async function work(fn: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const crates: Crate[] = data?.crates || [];
  const slots = data?.slots || 4;
  const unlocking = crates.some((c) => c.unlocking && !isReady(c, now));
  // One crate unlocks at a time, so at most one can take a video; its button shows only once
  // a video is loaded and ready to play.
  const active = crates.find((c) => c.unlocking && !isReady(c, now));
  const video = useVideo(
    data?.videoUnlock && active?.videosLeft && data.videosLeft
      ? { crateId: active.id }
      : null,
  );
  // Rubies open any crate now, started or not; a player who is short goes to the ruby shop.
  const rubyOpen = (crate: Crate) => {
    const cost = rubyCost(crate, now),
      short = (data?.rubies || 0) < cost;
    return (
      <Button
        icon="hexagon"
        label={`Open now · ${cost}`}
        primary={!short && crate.unlocking}
        disabled={busy}
        onPress={() =>
          short
            ? onShop
              ? onShop()
              : setError(`This crate needs ${cost} rubies.`)
            : void work(async () => {
                const r = await api(`/me/crates/${crate.id}/open`, "POST", {
                  spendRubies: true,
                });
                onPlayer(r.player);
                setStep(-1);
                setOpened(r);
                sfx("whoosh", 0.8);
                await load();
              })
        }
      />
    );
  };
  return (
    <ScrollView contentContainerStyle={s.page}>
      <View style={s.header}>
        <View>
          <Text style={s.title}>Crates</Text>
        </View>
        <View style={s.headerRight}>
          <View style={s.rubyPill}>
            <Feather name="hexagon" size={14} color="#ff5f6d" />
            <Text style={s.rubyCount}>
              {data?.rubies ?? player.rubies ?? 0}
            </Text>
          </View>
          <Button icon="arrow-left" label={backLabel} onPress={onClose} />
        </View>
      </View>
      {!!error && (
        <View style={s.alert}>
          <Feather name="alert-circle" size={15} color="#ffb6b6" />
          <Text accessibilityRole="alert" style={s.error}>
            {error}
          </Text>
        </View>
      )}
      {loading ? (
        <ActivityIndicator color="#ffd184" />
      ) : (
        <>
          <View style={s.slots}>
            {Array.from({ length: slots }, (_, i) => crates[i]).map(
              (crate, i) => (
                <Enter
                  key={crate?.id || `empty-${i}`}
                  index={i}
                  style={s.slotFrame}
                >
                  <Pulse
                    active={!!crate && isReady(crate, now)}
                    style={{ flex: 1 }}
                  >
                    <View
                      style={[
                        s.slot,
                        crate && { borderColor: `${tint(crate.tier)}66` },
                        crate &&
                          isReady(crate, now) && {
                            borderColor: `${tint(crate.tier)}`,
                          },
                      ]}
                    >
                      {crate ? (
                        <>
                          <LinearGradient
                            pointerEvents="none"
                            colors={[`${tint(crate.tier)}33`, "#00000000"]}
                            style={StyleSheet.absoluteFill}
                          />
                          <Image
                            source={icons.crate[crate.tier]}
                            style={s.crateArt}
                          />
                          <Text style={s.crateName}>{crate.name}</Text>
                          <Text style={s.crateMeta}>
                            {isReady(crate, now)
                              ? "Ready to open"
                              : crate.unlocking
                                ? countdown(crate.readyAt, now) + " left"
                                : `${crate.hours}h unlock`}
                          </Text>
                          {isReady(crate, now) ? (
                            <Button
                              primary
                              icon="gift"
                              label="Open"
                              disabled={busy}
                              onPress={() =>
                                void work(async () => {
                                  const r = await api(
                                    `/me/crates/${crate.id}/open`,
                                    "POST",
                                    {},
                                  );
                                  onPlayer(r.player);
                                  setStep(-1);
                                  setOpened(r);
                                  sfx("whoosh", 0.8);
                                  await load();
                                })
                              }
                            />
                          ) : crate.unlocking ? (
                            <>
                              {rubyOpen(crate)}
                              {crate.id === active?.id &&
                                data.videoUnlock &&
                                !data.videosLeft && (
                                  <Text style={s.crateMeta}>
                                    Videos back tomorrow
                                  </Text>
                                )}
                              {video && crate.id === active?.id && (
                                <Button
                                  icon="play-circle"
                                  label="Watch · −1h"
                                  disabled={busy}
                                  onPress={() =>
                                    void work(async () => {
                                      const before = crate.readyAt;
                                      const outcome = await showRewardedVideo({
                                        crateId: crate.id,
                                      });
                                      if (outcome !== "granted") return;
                                      // The server takes the hour off; read back until it shows.
                                      await untilGranted(async () => {
                                        const d = await api("/me/crates");
                                        setData(d);
                                        return (
                                          d.crates?.find(
                                            (c: Crate) => c.id === crate.id,
                                          )?.readyAt !== before
                                        );
                                      });
                                    })
                                  }
                                />
                              )}
                            </>
                          ) : (
                            <>
                              <Button
                                primary={!unlocking}
                                icon="unlock"
                                label="Start unlock"
                                disabled={busy || unlocking}
                                onPress={() =>
                                  void work(async () => {
                                    const r = await api(
                                      `/me/crates/${crate.id}/start`,
                                      "POST",
                                      {},
                                    );
                                    const due = crateReminder(r.crates);
                                    if (due)
                                      void remind(
                                        "crate",
                                        due.at,
                                        due.title,
                                        due.body,
                                      );
                                    await load();
                                  })
                                }
                              />
                              {rubyOpen(crate)}
                            </>
                          )}
                        </>
                      ) : (
                        <>
                          <View style={[s.crateChip, { opacity: 0.4 }]}>
                            <Feather name="plus" size={20} color="#7f96a8" />
                          </View>
                          <Text style={s.crateName}>Empty slot</Text>
                        </>
                      )}
                    </View>
                  </Pulse>
                </Enter>
              ),
            )}
          </View>
        </>
      )}

      <Modal
        supportedOrientations={["landscape"]}
        transparent
        visible={!!opened}
        animationType="fade"
        onRequestClose={() => setOpened(null)}
      >
        <Pressable
          style={s.scrim}
          disabled={!spotlight}
          // One button while a prize is on show; afterwards Collect stays reachable.
          accessible={spotlight}
          accessibilityRole={spotlight ? "button" : undefined}
          onPress={() => {
            celebrate(step + 1 < prizes.length ? "reward" : "coins");
            setStep(step + 1);
          }}
        >
          <View style={[s.sheet, s.reveal]}>
            {step < prizes.length && (
              <CrateBurst
                playing={!!opened}
                onDone={() => {
                  setStep(0);
                  celebrate("coins");
                }}
              >
                <Enter
                  key={step}
                  pop={spotlight}
                  from={0}
                  duration={spotlight ? 360 : 0}
                >
                  <Image
                    source={
                      spotlight
                        ? prizes[step].art
                        : icons.crate[opened?.opened?.tier || "practice"]
                    }
                    style={{ width: art, height: art }}
                  />
                </Enter>
              </CrateBurst>
            )}
            <Text style={s.heading}>{opened?.opened?.name}</Text>
            {spotlight && (
              <Enter key={step} pop style={{ alignItems: "center", gap: 10 }}>
                <View style={s.rewardRow}>
                  <CountUp value={prizes[step].value} style={s.bigValue} />
                  <Text style={s.bigValue}>{prizes[step].label}</Text>
                </View>
                <Pulse>
                  <Text style={s.tapHint}>TAP</Text>
                </Pulse>
              </Enter>
            )}
            {step >= prizes.length && (
              <Enter pop style={{ gap: 14, alignItems: "center" }}>
                <View style={s.prizes}>
                  {prizes.map((p, i) => (
                    <Enter key={p.key} index={i * 2} pop style={s.prize}>
                      <Image source={p.art} style={s.prizeArt} />
                      <Text style={s.rewardValue}>
                        {p.value.toLocaleString()}
                      </Text>
                      <Text style={s.prizeLabel}>{p.label.toUpperCase()}</Text>
                    </Enter>
                  ))}
                </View>
                {!!opened?.opened?.spentRubies && (
                  <Text style={s.copy}>
                    Opened early for {opened.opened.spentRubies} rubies.
                  </Text>
                )}
                <Button
                  primary
                  label="Collect"
                  onPress={() => setOpened(null)}
                />
              </Enter>
            )}
          </View>
        </Pressable>
      </Modal>
    </ScrollView>
  );
}
const s = StyleSheet.create({
  page: {
    padding: 18,
    gap: 12,
    paddingBottom: 50,
    maxWidth: 1100,
    width: "100%",
    alignSelf: "center",
  },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 12,
  },
  headerRight: { flexDirection: "row", alignItems: "center", gap: 10 },
  eyebrow: {
    color: "#f3c576",
    fontSize: 11,
    fontWeight: "800",
    letterSpacing: 2,
  },
  title: { color: "#fffdf3", fontSize: 26, fontWeight: "800" },
  rubyPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    minHeight: 40,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: "#ff5f6d55",
    backgroundColor: "#2a0f1499",
  },
  rubyCount: { color: "#ffd7db", fontSize: 15, fontWeight: "800" },
  copy: { color: "#a9c4d6", fontSize: 13, lineHeight: 21 },
  heading: { color: "#fffdf3", fontSize: 18, fontWeight: "800" },
  slots: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
  slotFrame: { flexGrow: 1, flexBasis: 190 },
  slot: {
    minHeight: 178,
    padding: 14,
    gap: 6,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "#ffffff1c",
    backgroundColor: "#04121def",
    overflow: "hidden",
    justifyContent: "flex-start",
    shadowColor: "#000",
    shadowOpacity: 0.5,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 8 },
    elevation: 8,
  },
  crateChip: {
    width: 36,
    height: 36,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#ffffff1f",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 4,
  },
  crateName: { color: "#fffdf3", fontSize: 15, fontWeight: "800" },
  crateMeta: { color: "#90aabd", fontSize: 12, marginBottom: 4 },

  shopRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 12,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "#ff5f6d44",
    backgroundColor: "#2a0f14aa",
  },
  shopArt: { width: 56, height: 56 },

  button: {
    minHeight: 40,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    paddingHorizontal: 12,
    borderRadius: 11,
    borderWidth: 1,
  },
  primary: { backgroundColor: "#eac183", borderColor: "#ffd9a5" },
  ghost: { backgroundColor: "#0a1f2edd", borderColor: "#ffffff24" },
  buttonText: { color: "#e6f0f7", fontWeight: "800", fontSize: 12 },
  alert: {
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    padding: 12,
    borderRadius: 11,
    borderWidth: 1,
    borderColor: "#8c4a4a",
    backgroundColor: "#2a1214cc",
  },
  error: { color: "#ffb6b6", fontSize: 14, flex: 1 },
  scrim: {
    flex: 1,
    backgroundColor: "#03080ce6",
    alignItems: "center",
    justifyContent: "center",
    padding: 20,
  },
  sheet: {
    width: "100%",
    maxWidth: 560,
    // The crate's burst of light stays inside the box; the art is sized so all of it fits.
    overflow: "hidden",
    borderRadius: 18,
    borderWidth: 1,
    borderColor: "#ffffff22",
    backgroundColor: "#061523",
  },
  reveal: { padding: 20, gap: 12, alignItems: "center" },
  crateArt: { width: 64, height: 64, marginTop: -6, marginBottom: -2 },
  rewardRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  rewardValue: { color: "#fffdf3", fontSize: 20, fontWeight: "800" },
  bigValue: { color: "#fffdf3", fontSize: 30, fontWeight: "900" },
  tapHint: {
    color: "#ffd05b",
    fontSize: 11,
    fontWeight: "900",
    letterSpacing: 3,
  },
  prizes: { flexDirection: "row", gap: 18 },
  prize: { alignItems: "center", gap: 2, minWidth: 96 },
  prizeArt: { width: 64, height: 64 },
  prizeLabel: {
    color: "#8fa8bb",
    fontSize: 10,
    fontWeight: "800",
    letterSpacing: 1.2,
  },
});
