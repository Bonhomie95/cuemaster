import { eventState, nextEventChange } from "./tournament";
import { useDeadline } from "./useDeadline";
import AccountCenter from "./AccountCenter";
import { warmTextures } from "../render/textures";
import { TableHost } from "../render/TableHost";
import {
  adPrivacyOptionsRequired,
  setInterstitialUnit,
  showAdPrivacyOptions,
} from "./ads";
import AsyncStorage from "@react-native-async-storage/async-storage";
import Welcome from "./Welcome";
import InviteCard from "./Invite";
import Shop from "./Shop";
import MorePage from "./MorePage";
import Leagues from "./Leagues";
import HowToPlay from "./HowToPlay";
import { setDirectCue } from "./cueControl";
import { setSound } from "./sound";
import { enableReminders } from "./notify";
import { DailyHub, DailyTab, LuckyCard } from "./DailyRewards";
import { PlayerBadge, CurrencyPill } from "./TopBar";
import { restorePending } from "./billing";
import { comeBack } from "./notify";
import { Press, Enter, CountUp, PageFade, Pulse, Tap } from "./motion";
import { celebrate, useAwake } from "./feedback";
import MatchSearch, { SearchKind } from "./MatchSearch";
import { online } from "../game/online";
import { CpuOpponent } from "../game/cpu";
import CueShop from "./CueShop";
import * as Crypto from "expo-crypto";
import Constants from "expo-constants";
import * as Application from "expo-application";
import { tooOld } from "./outdated";
import MatchVenues, { VenueMode } from "./MatchVenues";
import { localWinner, eightBallNote } from "../game/localMatch";
import { dailyTarget } from "../physics/engine";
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
  ScrollView,
  Image,
  ImageBackground,
  TextInput,
  Modal,
  ActivityIndicator,
  useWindowDimensions,
  Platform,
  Linking,
  BackHandler,
  ToastAndroid,
} from "react-native";
import {
  SafeAreaProvider,
  useSafeAreaInsets,
} from "react-native-safe-area-context";
import { LinearGradient } from "expo-linear-gradient";
import Feather from "@expo/vector-icons/Feather";
import { StatusBar } from "expo-status-bar";
import * as SplashScreen from "expo-splash-screen";
import {
  api,
  ApiError,
  restoreToken,
  saveToken,
  clearToken,
  Player,
  Catalog,
  Venue,
  Challenge,
  Tournament,
  ProviderConfig,
  LuckyResult,
  Today,
  flag,
  lockOf,
  coinsShort,
} from "./api";
import { signInProvider } from "./identity";
import { welcome, entryArt, venueArt, clubRoom } from "./art";
import {
  AVATAR_COUNT,
  Avatar,
  clearCustomAvatar,
  pickCustomAvatar,
  useCustomAvatar,
} from "./avatar";
import ProviderButton from "./ProviderButton";
import PhonePreview from "./PhonePreview";
import Lobby, { IconButton } from "./Lobby";
import TableGame, { MatchResult } from "../../TableGame";
import { session, seededRandom } from "../game/session";
import { RULES_KNOWN } from "../game/progress";
import type { LeaderReplay } from "./api";
void SplashScreen.preventAutoHideAsync().catch(() => {});
/** The least time the entry screen shows, so its art registers before the club opens. */
const ENTRY_MS = 1500;
/** One line under the entry screen's spinner, drawn per launch like its background. */
const TIPS = [
  "Win in one city to open the next.",
  "Win your way from Lagos to Monaco.",
  "Your flag sits beside your name at every table.",
];
const tip = TIPS[Math.floor(Math.random() * TIPS.length)];
type Page =
  | "home"
  | "tables"
  | "practice"
  | "events"
  | "profile"
  | "matches"
  | "cues"
  | "leaderboard"
  | "blocked"
  | "shop"
  | "daily"
  | "more"
  | "settings"
  | "help"
  | "invite"
  | "leagues";
type Launch = {
  day?: string;
  kind: "free" | "practice" | "event" | "local" | "daily" | "online" | "lucky";
  drill: string;
  ticket?: string;
  challenge?: Challenge;
  eventId?: string;
  /** Target balls for event and daily launches. */
  targets?: number[];
  label?: string;
  matchId?: string;
  opponent?: CpuOpponent;
  venue?: Venue;
  /** The rival's dice for a house match; the referee replays the rack from the same seed. */
  seed?: number;
  /** The match's rules tier, as the server recorded it. */
  rules?: number;
  /** How the computer takes ball in hand in this rack, as the server recorded it. */
  placement?: number;
};
/** Where an open house or pass-and-play rack keeps its shot record on this phone. */
const rackKey = (matchId: string) => "localMatch." + matchId;
const keepRack = (matchId: string) =>
  void AsyncStorage.setItem(
    rackKey(matchId),
    JSON.stringify(session.actions),
  ).catch(() => {});
const money = (n: number) => coinsShort(n, 1_000_000);
function Action({
  label,
  onPress,
  secondary = false,
  disabled = false,
}: {
  label: string;
  onPress: () => void;
  secondary?: boolean;
  disabled?: boolean;
}) {
  return (
    <Press
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      onPress={onPress}
      style={[u.action, secondary && u.secondary, disabled && { opacity: 0.4 }]}
    >
      <Text style={[u.actionText, secondary && { color: "#e4ecf4" }]}>
        {label}
      </Text>
    </Press>
  );
}
function Performance({ player }: { player: Player }) {
  const stats = player.stats;
  const rows = [
    {
      name: "Online",
      wins: stats.onlineWins || 0,
      losses: stats.onlineLosses || 0,
      color: "#42eac6",
      icon: "globe",
    },
    {
      name: "Computer",
      wins: stats.cpuWins || 0,
      losses: stats.cpuLosses || 0,
      color: "#62baff",
      icon: "cpu",
    },
    {
      name: "Pass & play",
      wins: stats.localWins || 0,
      losses: stats.localLosses || 0,
      color: "#d6a1ff",
      icon: "users",
    },
  ] as const;
  return (
    <LinearGradient
      colors={["#10384c", "#091f31"]}
      style={{
        borderRadius: 15,
        padding: 14,
        gap: 13,
        borderColor: "#387088",
        borderWidth: 1,
      }}
    >
      <View style={u.between}>
        <Text style={u.rewardText}>
          <Feather name="award" color="#ffe196" size={16} />{" "}
          {player.trophies || 0} trophies
        </Text>
        <Text style={{ color: "#ffce85", fontWeight: "700", fontSize: 12 }}>
          Best streak {stats.bestStreak || 0}
        </Text>
      </View>
      {rows.map((r) => {
        const n = r.wins + r.losses,
          rate = n ? Math.round((100 * r.wins) / n) : 0;
        return (
          <View
            key={r.name}
            accessible
            accessibilityLabel={
              r.name + ", " + r.wins + " wins, " + r.losses + " losses"
            }
            style={{ gap: 6 }}
          >
            <View
              style={{ flexDirection: "row", gap: 7, alignItems: "center" }}
            >
              <Feather name={r.icon} size={14} color={r.color} />
              <Text
                style={{
                  flex: 1,
                  color: "#f5fbff",
                  fontSize: 13,
                  fontWeight: "700",
                }}
              >
                {r.name}
              </Text>
              <Text style={{ color: "#cfdeec", fontSize: 12 }}>
                {r.wins} W · {r.losses} L
              </Text>
              <Text
                style={{
                  color: r.color,
                  fontSize: 14,
                  fontWeight: "900",
                  minWidth: 42,
                  textAlign: "right",
                }}
              >
                {n ? rate + "%" : "—"}
              </Text>
            </View>
            <View
              style={{
                height: 6,
                borderRadius: 4,
                backgroundColor: "#04131f",
                overflow: "hidden",
              }}
            >
              <LinearGradient
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 0 }}
                colors={[r.color + "88", r.color]}
                style={{
                  height: 6,
                  borderRadius: 4,
                  width: (rate + "%") as any,
                }}
              />
            </View>
          </View>
        );
      })}
      <Text style={{ color: "#b8d6e6", fontSize: 12 }}>
        Current streak · {Math.max(0, stats.cpuStreak || 0)} wins against the
        computer
      </Text>
    </LinearGradient>
  );
}
/**
 * One tappable row: an icon chip, a label, an optional second line and a trailing chevron.
 * Used for in-app navigation and for the privacy, terms, support and deletion pages that
 * both stores require to be reachable from inside the app.
 */
function NavRow({
  icon,
  label,
  detail,
  url,
  danger = false,
  onPress,
}: {
  icon: React.ComponentProps<typeof Feather>["name"];
  label: string;
  detail?: string;
  url?: string;
  danger?: boolean;
  onPress?: () => void;
}) {
  const [failed, setFailed] = useState(false);
  const external = !onPress;
  const disabled = external && !url;
  const tint = danger ? "#ff9b8a" : external ? "#9fc0d6" : "#ffd05b";
  return (
    <Press
      accessibilityRole={external ? "link" : "button"}
      accessibilityLabel={external ? `${label}. Opens in your browser.` : label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={() => {
        if (onPress) return onPress();
        setFailed(false);
        if (url) Linking.openURL(url).catch(() => setFailed(true));
      }}
      style={[
        u.navRow,
        danger && { borderColor: "#7a3a35" },
        disabled && { opacity: 0.45 },
      ]}
    >
      <View style={[u.navChip, danger && { borderColor: "#7a3a35" }]}>
        <Feather name={icon} size={16} color={tint} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={[u.navLabel, danger && { color: "#ffcfc6" }]}>
          {label}
        </Text>
        {!!(failed || detail) && (
          <Text
            accessibilityRole={failed ? "alert" : undefined}
            style={[u.navDetail, failed && { color: "#ffb6b6" }]}
          >
            {failed ? "Could not open this page." : detail}
          </Text>
        )}
      </View>
      <Feather
        name={external ? "external-link" : "chevron-right"}
        size={15}
        color="#7f9bb0"
      />
    </Press>
  );
}
function Tag({
  children,
  gold = false,
}: {
  children: React.ReactNode;
  gold?: boolean;
}) {
  return (
    <Text
      style={[
        u.tag,
        gold && { color: "#e5c98f", backgroundColor: "#d2b46c18" },
      ]}
    >
      {children}
    </Text>
  );
}
export default function Club() {
  // The screen stays on for as long as the app is open: home, queue, table and videos alike.
  useAwake("app");
  return (
    <SafeAreaProvider>
      <View style={{ flex: 1, backgroundColor: "#080c15" }}>
        {/* The 3D table lives here for the whole session, under every page, so a match opens
            on a scene that is already drawn. */}
        <TableHost />
        <ClubBody />
      </View>
    </SafeAreaProvider>
  );
}
function ClubBody() {
  const insets = useSafeAreaInsets();
  const win = useWindowDimensions();
  // The app is landscape-locked, but on device the window can still report portrait numbers
  // during and after rotation, which squashed the club into a 16:9 band. Trust the orientation.
  const width = Math.max(win.width, win.height),
    height = Math.min(win.width, win.height);
  const small = width < 850,
    compact = height < 550;
  const entryRequest = useRef<{ venueId: string; id: string } | null>(null);
  const [offline, setOffline] = useState(false);
  const [boot, setBoot] = useState(true),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [player, setPlayer] = useState<Player | null>(null),
    [catalog, setCatalog] = useState<Catalog | null>(null),
    [config, setConfig] = useState<ProviderConfig>({
      google: false,
      apple: false,
      googleWebClientId: "",
    });
  // The free server can take up to a minute to wake. Past a few seconds the boot screen offers
  // the table, and the club is there when the player comes back.
  const [slowBoot, setSlowBoot] = useState(false);
  useEffect(() => {
    setSlowBoot(false);
    if (!boot) return;
    const t = setTimeout(() => setSlowBoot(true), 6000);
    return () => clearTimeout(t);
  }, [boot]);
  const practiceOffline = () => {
    session.skin = 0;
    session.rules = 0;
    session.reset("break");
    setOffline(true);
  };
  // Offer only a sign-in that can work: the server must have the provider set up, and on iPhone
  // Google also needs its client id in this build and Sign in with Apple beside it (App Store
  // guideline 4.8). A button that only says "awaiting setup" is a review rejection.
  const signIns = {
    google:
      config.google &&
      (Platform.OS !== "ios" ||
        (!!process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID && config.apple)),
    apple: config.apple && (Platform.OS === "ios" || Platform.OS === "web"),
  };
  const anySignIn = signIns.google || signIns.apple;
  // Paid offers appear only where purchases are switched on. The web build is for inspection
  // and cannot buy, so it shows them as they will look.
  const sells =
    Platform.OS === "web" ||
    !!(Platform.OS === "ios" ? config.billing?.ios : config.billing?.android);
  const [shopFrom, setShopFrom] = useState<Page>("home");
  const [shopTab, setShopTab] = useState<"offers" | "rubies" | "coins">(
    "offers",
  );
  const [hubTab, setHubTab] = useState<DailyTab>("daily");
  const [venueMode, setVenueMode] = useState<VenueMode>("online");
  const [page, setPage] = useState<Page>("home"),
    [adult, setAdult] = useState(false),
    [launch, setLaunch] = useState<Launch | null>(null),
    [toast, setToast] = useState(""),
    [reward, setReward] = useState<{ xp: number; coins: number } | null>(null),
    // Today's Daily Shot board, shown with the reward once a run is verified.
    [dailyTop, setDailyTop] = useState<any[] | null>(null),
    [event, setEvent] = useState<Tournament | null>(null),
    [eventDetail, setEventDetail] = useState<any>(null),
    [rules, setRules] = useState(false),
    [locked, setLocked] = useState<Venue | null>(null),
    [deleting, setDeleting] = useState(false),
    [adPrivacy, setAdPrivacy] = useState(false),
    [deleteText, setDeleteText] = useState("");
  const showShop = (tab: typeof shopTab) => {
    if (page !== "shop") setShopFrom(page);
    setShopTab(tab);
    setPage("shop");
  };
  // The pages behind this one, for Android's back button. Home is the root; going to the page
  // on top (by back or by a button) steps back rather than adding to the trail.
  const trail = useRef<Page[]>([]);
  const lastPage = useRef<Page>(page);
  useEffect(() => {
    const t = trail.current;
    if (page === "home") trail.current = [];
    else if (t[t.length - 1] === page) t.pop();
    else t.push(lastPage.current);
    lastPage.current = page;
  }, [page]);
  useEffect(() => {
    if (page === "profile") void adPrivacyOptionsRequired().then(setAdPrivacy);
  }, [page]);
  const [verificationError, setVerificationError] = useState("");
  /** A brand-new guest picks a name and flag before anyone else sees "Rookie". */
  const [naming, setNaming] = useState(false);
  const [levelUp, setLevelUp] = useState<number | null>(null);
  // A new level waits until a win has finished dealing its prizes.
  const [revealing, setRevealing] = useState(false);
  const levelShown = levelUp !== null && !revealing;
  useEffect(() => {
    if (levelShown) celebrate("levelup");
  }, [levelShown]);
  const lastLevel = useRef<number | null>(null);
  const lastLocks = useRef<Record<string, string> | null>(null);
  const retryVerification = useRef<(() => void) | null>(null);
  const [name, setName] = useState(""),
    [country, setCountry] = useState(""),
    [avatar, setAvatar] = useState(0);
  const customAvatar = useCustomAvatar();
  useSyncExternalStore(
    session.subscribe,
    () => Number(session.directCue) * 2 + Number(session.sound),
  );
  const launchRef = useRef<Launch | null>(null),
    submitted = useRef(false),
    verifying = useRef<Launch | null>(null);
  const bootstrap = async () => {
    setBoot(true);
    setError("");
    const started = Date.now();
    try {
      const [cat, cfg] = await Promise.all([
        // Render's free service can take close to a minute to wake after idle.
        // Allow that first connection without retrying account/reward writes.
        api<Catalog>("/catalog", "GET", undefined, 65000),
        api<ProviderConfig>("/config", "GET", undefined, 65000),
      ]);
      if ((cfg.competitionVersion ?? 0) < 2)
        throw new Error(
          "The club server needs an update for free matches. Practice is available offline.",
        );
      setCatalog(cat);
      setConfig(cfg);
      setInterstitialUnit(cfg.interstitial);
      if (await restoreToken()) {
        try {
          setPlayer(await api<Player>("/me"));
          comeBack();
          // A purchase paid for but not yet credited (a crash, a dropped connection) is
          // claimed now; the store keeps it open until the server confirms.
          void restorePending()
            .then((p) => p && setPlayer(p))
            .catch(() => {});
        } catch (e) {
          if (e instanceof ApiError && e.status === 401) await clearToken();
          else throw e;
        }
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      // Long enough to see the entry art on a fast connection, never longer than the boot.
      await new Promise((r) =>
        setTimeout(r, Math.max(0, ENTRY_MS - (Date.now() - started))),
      );
      setBoot(false);
      void SplashScreen.hideAsync().catch(() => {});
      // Bake the table textures while the player is still in the club, so a table opens at once.
      const warmStart = Date.now();
      void warmTextures()
        .then(() => {
          if (__DEV__)
            console.log(
              `CueMaster textures warmed in ${Date.now() - warmStart} ms`,
            );
        })
        .catch(() => {});
    }
  };
  useEffect(() => {
    void bootstrap();
  }, []);
  useEffect(() => {
    if (player) {
      setName(player.name);
      setCountry(player.country);
      setAvatar(player.avatar);
    }
    // A level is the one piece of progress worth stopping for. Sign-in and sign-out set the
    // baseline silently; only a level gained while playing is celebrated.
    if (!player) {
      lastLevel.current = null;
      lastLocks.current = null;
      return;
    }
    if (lastLevel.current !== null && player.level > lastLevel.current) {
      setLevelUp(player.level);
    } else if (lastLocks.current) {
      // A table opened by wins rather than by a level: say so, the level card covers the rest.
      const opened = catalog?.venues.find(
        (v) => lastLocks.current![v.id] && !player.locks?.[v.id],
      );
      if (opened) setToast(`${opened.name} is open.`);
    }
    lastLevel.current = player.level;
    lastLocks.current = player.locks || null;
  }, [player]);
  useEffect(() => {
    launchRef.current = launch;
    submitted.current = false;
  }, [launch]);
  // Back to a live online table after the app was closed mid-match.
  const playerId = player?.id;
  useEffect(() => {
    if (playerId) void online.resumeIfAny();
  }, [playerId]);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(""), 6500);
    return () => clearTimeout(timer);
  }, [toast]);
  useEffect(
    () =>
      session.subscribe(() => {
        const l = launchRef.current;
        if (
          !l ||
          l.kind === "free" ||
          l.kind === "local" ||
          l.kind === "lucky" ||
          l.kind === "online" ||
          session.running ||
          !session.shots ||
          submitted.current ||
          verifying.current === l ||
          retryVerification.current ||
          session.drill !== l.drill
        )
          return;
        if (session.usedPlacement || session.imported) {
          setToast(
            session.imported
              ? "Replays don't count. Restart to play it yourself."
              : "Ball placement voids the reward. Restart to earn it.",
          );
          submitted.current = true;
          return;
        }
        const ids = session.world.balls
            .filter((b) => b.id !== 0 && b.pocketed)
            .map((b) => b.id),
          targets = l.challenge?.targets || l.targets || [1];
        const complete = targets.length
          ? targets.every((id) => ids.includes(id))
          : ids.some((id) => id !== 8);
        if (!complete || session.progress.scratch) return;
        const body =
          l.kind === "practice"
            ? { ticket: l.ticket, shots: [...session.replayShots] }
            : { shots: [...session.replayShots] };
        const submit = () => {
          verifying.current = l;
          setVerificationError("");
          api(
            l.kind === "event"
              ? `/tournaments/${l.eventId}/submit`
              : l.kind === "daily"
                ? "/daily/submit"
                : "/practice/complete",
            "POST",
            body,
          )
            .then((result) => {
              setPlayer(result.player);
              if (launchRef.current === l) {
                submitted.current = true;
                retryVerification.current = null;
                setReward(result.reward);
                if (l.kind === "daily")
                  void api("/daily")
                    .then((d) => setDailyTop(d.leaderboard))
                    .catch(() => {});
              }
            })
            .catch((e) => {
              if (launchRef.current === l) {
                retryVerification.current = submit;
                setVerificationError(e.message);
              }
            })
            .finally(() => {
              if (verifying.current === l) verifying.current = null;
            });
        };
        submit();
      }),
    [],
  );
  /**
   * The Daily Aim goes to the server the moment it is struck, so a prize can never be chosen
   * after watching where the ball went; the verdict card waits for the ball to stop.
   */
  const [lucky, setLucky] = useState<{
    result: LuckyResult | null;
    error: string;
    settled: boolean;
  } | null>(null);
  const luckySent = useRef(false);
  useEffect(
    () =>
      session.subscribe(() => {
        // Only a live stroke on the Daily Aim layout counts: never a pasted replay code (a known
        // bullseye) or a rack opened from the table menu.
        if (
          launchRef.current?.kind !== "lucky" ||
          !session.shots ||
          session.drill !== "lucky" ||
          session.imported
        )
          return;
        if (!luckySent.current) {
          luckySent.current = true;
          setLucky({ result: null, error: "", settled: false });
          const attempt = launchRef.current;
          api<LuckyResult>("/me/lucky", "POST", {
            day: launchRef.current.day,
            shot: session.replayShots[0],
          }).then(
            (r) => {
              setPlayer(r.player);
              if (launchRef.current === attempt)
                setLucky((v) => v && { ...v, result: r });
            },
            (e) => {
              if (launchRef.current === attempt)
                setLucky((v) => v && { ...v, error: e.message });
            },
          );
        }
        if (!session.running)
          setLucky((v) => (v && !v.settled ? { ...v, settled: true } : v));
      }),
    [],
  );
  const working = useRef(false);
  async function work(fn: () => Promise<void>) {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      setToast((e as Error).message);
    } finally {
      working.current = false;
      setBusy(false);
    }
  }
  const guest = () =>
    work(async () => {
      if (!adult) throw new Error("Confirm you are 18 or older to continue.");
      const result = await api("/auth/guest", "POST", { adultConfirmed: true });
      await saveToken(result.token);
      setPlayer(result.player);
      setNaming(true);
    });
  const login = (provider: "google" | "apple") =>
    work(async () => {
      if (!player && !adult)
        throw new Error("Confirm you are 18 or older to continue.");
      const result = await signInProvider(provider, config);
      await saveToken(result.token);
      setPlayer(result.player);
      setToast(
        result.switchedAccount
          ? "Signed in to your existing account. Its saved progress is loaded."
          : "Account connected. Your progress is saved.",
      );
    });
  const selected =
    catalog?.venues.find((v) => v.id === player?.selectedTable) ||
    catalog?.venues[0];
  function openGame(l: Launch, v = selected, resumed = false) {
    if (!v) return;
    setVerificationError("");
    setToast("");
    retryVerification.current = null;
    session.cpu = l.opponent || null;
    session.matchRules = l.kind === "local";
    // Without the match seed the rival plays its own game here and the referee's replay cannot
    // follow the recorded shots, so a won rack would never verify.
    session.rng = l.seed === undefined ? Math.random : seededRandom(l.seed);
    session.cueIds = [player?.selectedCue || "club", "club"];
    session.skin = v.skin;
    session.rules = l.rules || 0;
    session.botPlacement = l.placement || 0;
    session.reset(l.drill);
    if (l.day) session.aimTarget = dailyTarget(l.day);
    if (l.kind === "local" && l.matchId) {
      // Every action goes to the phone's storage, so an open rack can be rebuilt after the app
      // is closed (see resumeLocal).
      const id = l.matchId;
      session.onAction = () => keepRack(id);
      // A resumed rack is written once it has been rebuilt: writing the empty table first lost
      // the record if the app closed again before the next shot.
      if (!resumed) keepRack(id);
    }
    launchRef.current = l;
    submitted.current = false;
    setSearch(null);
    setResult(null);
    setLaunch(l);
  }
  const enterLocal = (v: Venue, mode: "local" | "cpu" = "local") =>
    work(async () => {
      const active = await api("/local-matches/active");
      if (active) {
        // The rack is rebuilt from the shot record this phone kept; without one (another phone,
        // a reinstall) the only way out is to quit it.
        const kept = await AsyncStorage.getItem(rackKey(active.id)).catch(
          () => null,
        );
        setSearch(null);
        setAbandoned({ ...active, actions: kept ? JSON.parse(kept) : null });
        return;
      }
      if (entryRequest.current?.venueId !== v.id)
        entryRequest.current = { venueId: v.id, id: Crypto.randomUUID() };
      const result = await api("/local-matches/start", "POST", {
        venueId: v.id,
        requestId: entryRequest.current.id,
        mode,
        rules: RULES_KNOWN,
        // The computer places ball in hand for a straight pot (Session.botPlacement).
        placement: 1,
      });
      setPlayer(result.player);
      entryRequest.current = null;
      openGame(
        {
          kind: "local",
          drill: "break",
          matchId: result.match.id,
          venue: v,
          opponent: result.match.opponent,
          seed: result.match.seed,
          rules: result.match.rules,
          placement: result.match.placement,
        },
        v,
      );
    });
  /** Reopen the rack the server still holds for this player, exactly where it was left. */
  const resumeLocal = (m: any) =>
    work(async () => {
      const v = catalog?.venues.find((x) => x.id === m.venueId);
      if (!v) throw new Error("That venue is no longer available.");
      openGame(
        {
          kind: "local",
          drill: "break",
          matchId: m.id,
          venue: v,
          opponent: m.opponent || undefined,
          seed: m.seed,
          rules: m.rules,
          placement: m.placement,
        },
        v,
        true,
      );
      try {
        session.restore(m.actions || []);
      } catch {
        leaveGame();
        throw new Error(
          "That rack could not be rebuilt. Quit it to start fresh.",
        );
      }
      keepRack(m.id);
      setAbandoned(null);
      entryRequest.current = null;
    });
  const [search, setSearch] = useState<{
    venue: Venue | null;
    kind: SearchKind;
    code?: string;
  } | null>(null);
  // Android's back button: the table and open dialogs handle their own; a search is called off;
  // a page steps back to the one before it; at home a second press within 2 s leaves the app.
  const backState = useRef({ page, search, launch, offline, player });
  backState.current = { page, search, launch, offline, player };
  const exitArmed = useRef(0);
  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      const { page, search, launch, offline, player } = backState.current;
      if (launch || offline) return false;
      if (search) {
        online.cancel();
        setSearch(null);
        return true;
      }
      if (player && page !== "home") {
        setPage(trail.current[trail.current.length - 1] || "home");
        return true;
      }
      if (Date.now() - exitArmed.current < 2000) return false;
      exitArmed.current = Date.now();
      ToastAndroid.show("Press back again to exit", ToastAndroid.SHORT);
      return true;
    });
    return () => sub.remove();
  }, []);
  // An invite link (cuemaster://join/CODE) drops the player straight onto the friend's table.
  const [invite, setInvite] = useState("");
  useEffect(() => {
    const read = (url: string | null) => {
      const code = url?.match(/join\/([A-Z2-9]{5})/i)?.[1];
      if (code) setInvite(code.toUpperCase());
    };
    void Linking.getInitialURL()
      .then(read)
      .catch(() => {});
    const sub = Linking.addEventListener("url", (e) => read(e.url));
    return () => sub.remove();
  }, []);
  useEffect(() => {
    if (!invite || !player || launch) return;
    setSearch({ venue: null, kind: "join", code: invite });
    setInvite("");
  }, [invite, player, launch]);
  /** What the table shows when a competitive rack ends: filled in by the server's verdict. */
  const [result, setResult] = useState<MatchResult | null>(null);
  const [abandoned, setAbandoned] = useState<any>(null);
  // A found opponent opens the table straight away; the session is already seated by `online`.
  const liveRevision = useSyncExternalStore(online.subscribe, online.snapshot);
  const liveMatchId = online.status === "playing" ? online.match?.id : null;
  useEffect(() => {
    const m = online.match;
    if (!liveMatchId || !m) return;
    setSearch(null);
    setResult(null);
    setToast("");
    const l: Launch = {
      kind: "online",
      drill: "break",
      venue: m.venue,
      label: `${m.venue.name} · online`,
    };
    launchRef.current = l;
    setLaunch(l);
  }, [liveMatchId]);
  // The new balance and level wait for the result card: adopting them at once opened the
  // level-up dialog over the deciding shot and gave the result away.
  useEffect(() => {
    const r = online.result;
    if (!r?.player) return;
    // A moment after the card itself, so a level gained waits for its prizes to be dealt.
    const t = setTimeout(
      () => setPlayer(r.player!),
      Math.max(0, r.revealAt - Date.now()) + 250,
    );
    return () => clearTimeout(t);
  }, [liveRevision]);
  /**
   * Report a finished (or abandoned) rack. A finished rack stays on the table behind the result
   * card; an abandoned one is a forfeit and goes back to the venues.
   */
  const settling = useRef<string | null>(null);
  const finishLocal = () =>
    work(async () => {
      if (!launch?.matchId || settling.current === launch.matchId) return;
      const winner = localWinner(session.progress);
      settling.current = launch.matchId;
      let r;
      try {
        r = await api(
          `/local-matches/${launch.matchId}/finish`,
          "POST",
          {
            outcome:
              winner === null ? "forfeit" : winner === 0 ? "won" : "lost",
            // The referee replays these against the same rival seed before a win counts.
            actions: launch.opponent ? session.actions : undefined,
          },
          // The replay waits its turn for the referee, and the free server may be waking up.
          65000,
        );
      } catch (e) {
        settling.current = null;
        throw e;
      }
      setPlayer(r.player);
      void AsyncStorage.removeItem(rackKey(launch.matchId)).catch(() => {});
      if (winner === null) {
        setToast("Match forfeited.");
        leaveGame();
        setPage("matches");
        return;
      }
      const rival = launch.opponent?.name || "Player 2";
      const unverified = winner === 0 && !!launch.opponent && !r.verified;
      setResult({
        won: winner === 0 && !unverified,
        title: unverified
          ? "Win not verified"
          : winner === 0
            ? "You win"
            : `${rival} wins`,
        xp: r.xp || 0,
        note: !launch.opponent
          ? "Pass & play"
          : unverified
            ? "Replay verification failed."
            : winner === 0
              ? ""
              : eightBallNote(session.progress, rival) || "",
      });
    });
  useEffect(
    () =>
      session.subscribe(() => {
        const l = launchRef.current;
        if (
          l?.kind === "local" &&
          session.progress.finished &&
          !session.running &&
          settling.current !== l.matchId
        )
          void finishLocal();
      }),
    [launch, player],
  );
  const equip = (v: Venue) =>
    work(async () => {
      if (!player) return;
      if (lockOf(player, v)) {
        setLocked(v);
        return;
      }
      setPlayer(await api<Player>("/me/table", "POST", { tableId: v.id }));
      setToast(`${v.name} equipped.`);
    });
  const startChallenge = (c: Challenge) =>
    work(async () => {
      const result = await api("/practice/start", "POST", {
        challengeId: c.id,
        tableId: selected!.id,
      });
      openGame({
        kind: "practice",
        drill: c.drill,
        challenge: c,
        ticket: result.ticket,
      });
    });
  const eventRequest = useRef(0);
  const [joinError, setJoinError] = useState("");
  const [, refreshEventTime] = useState(0);
  const eventTime = Date.now();
  useDeadline(event ? nextEventChange([event], eventTime) : NaN, () =>
    refreshEventTime((n) => n + 1),
  );
  const closeEvent = () => {
    eventRequest.current++;
    setEvent(null);
  };
  const availability = event
    ? eventState(event, !!eventDetail?.entry, eventTime)
    : "Closed";
  const viewEvent = (t: Tournament) => {
    const request = ++eventRequest.current;
    setJoinError("");
    setEvent(t);
    setEventDetail(null);
    setRules(false);
    void api(`/tournaments/${t.id}`)
      .then((detail) => {
        if (request !== eventRequest.current) return;
        setEventDetail(detail);
        setEvent((current) => (current?.id === t.id ? detail.event : current));
        setCatalog(
          (current) =>
            current && {
              ...current,
              tournaments: current.tournaments.map((e) =>
                e.id === t.id ? detail.event : e,
              ),
            },
        );
      })
      // The popup covers the toast, so the board says it could not load instead of spinning.
      .catch((e) => {
        if (request === eventRequest.current)
          setEventDetail({ leaderboard: [], error: e.message });
      });
  };
  const enterEvent = () =>
    work(async () => {
      if (!event) return;
      const request = eventRequest.current;
      setJoinError("");
      try {
        await api("/tournaments/" + event.id + "/enter", "POST", {
          acceptRules: rules,
        });
      } catch (e) {
        if (request === eventRequest.current) {
          if (e instanceof ApiError && e.status === 409) viewEvent(event);
          setJoinError((e as Error).message);
        }
        return;
      }
      if (request !== eventRequest.current) return;
      const id = event.id,
        ghost = eventDetail?.leaderReplay as LeaderReplay | null;
      setEvent(null);
      openGame({
        kind: "event",
        drill: event.drill || "pocket",
        targets: event.targets,
        eventId: id,
        label: event.name,
      });
      if (ghost) {
        session.setGhost(ghost.shots);
        setToast(`${ghost.name}'s best run plays alongside you as a ghost.`);
      }
    });
  const startDaily = () =>
    work(async () => {
      setDailyTop(null);
      const daily = await api("/daily");
      openGame({
        kind: "daily",
        drill: daily.drill,
        targets: daily.targets,
        label: `DAILY SHOT · ${daily.date}`,
      });
      const ghost = daily.leaderReplay as LeaderReplay | null;
      if (ghost) {
        session.setGhost(ghost.shots);
        setToast(`${ghost.name} leads today.`);
      }
    });
  const startLucky = (day: string) => {
    luckySent.current = false;
    setLucky(null);
    openGame({ kind: "lucky", drill: "lucky", day, label: "DAILY AIM" });
  };
  // An unplayed Daily Aim can sit open across the UTC reset. Only replace
  // a waiting target, never an active shot, its result, or another rack.
  useDeadline(
    launch?.kind === "lucky" && launch.day
      ? Date.parse(launch.day) + 86400000
      : NaN,
    () => {
      if (session.running || session.shots || luckySent.current) return;
      void api<Today>("/me/today")
        .then((next) => {
          if (
            launchRef.current === launch &&
            !session.running &&
            !session.shots &&
            !luckySent.current &&
            next.date !== launch?.day &&
            next.lucky.free
          )
            startLucky(next.date);
        })
        .catch(() => {
          if (launchRef.current === launch)
            setToast(
              "Daily Aim couldn’t refresh. Reopen it when you’re online.",
            );
        });
    },
  );
  const leaveGame = () => {
    session.cpu = null;
    session.endOnline();
    setResult(null);
    setVerificationError("");
    retryVerification.current = null;
    setLaunch(null);
    launchRef.current = null;
    setPage("home");
  };
  const topMessage = toast ? (
    // Only the × takes touches: the strip sits over the table's bottom controls.
    <View
      style={u.toast}
      accessibilityLiveRegion="polite"
      pointerEvents="box-none"
    >
      <Text style={u.toastText} pointerEvents="none">
        {toast}
      </Text>
      <Tap
        accessibilityRole="button"
        accessibilityLabel="Dismiss message"
        onPress={() => setToast("")}
        style={{ padding: 10 }}
      >
        <Text style={{ color: "#fff" }}>×</Text>
      </Tap>
    </View>
  ) : null;
  const verificationModal = (
    <Modal
      supportedOrientations={["landscape"]}
      visible={!!verificationError}
      transparent
      animationType="fade"
      onRequestClose={() => setVerificationError("")}
    >
      <View style={u.scrim}>
        <ScrollView
          style={u.eventModal}
          contentContainerStyle={{ padding: 24, gap: 14 }}
        >
          <Text style={u.modalTitle}>Your result is waiting.</Text>
          <Text style={u.body}>{verificationError}</Text>
          <Action
            label="Retry verification"
            onPress={() => retryVerification.current?.()}
          />
          <Action secondary label="Return to club" onPress={leaveGame} />
        </ScrollView>
      </View>
    </Modal>
  );
  const levelVenue = catalog?.venues.find((v) => v.level === levelUp),
    levelLock = levelVenue && player ? lockOf(player, levelVenue) : null;
  const levelModal = (
    <Modal
      supportedOrientations={["landscape"]}
      visible={levelShown}
      transparent
      animationType="fade"
      onRequestClose={() => setLevelUp(null)}
    >
      <View style={u.scrim}>
        <Enter pop from={0} style={[u.eventModal, u.levelCard]}>
          <Pulse style={u.levelBadge}>
            <Text style={u.levelNumber}>{levelUp}</Text>
          </Pulse>
          <Text style={u.modalTitle}>Level {levelUp}</Text>
          {!!levelVenue && (
            <Text style={u.body}>
              {levelLock
                ? `${levelVenue.name} is in reach: ${levelLock}.`
                : `${levelVenue.name} is open.`}
            </Text>
          )}
          <Action label="Keep playing" onPress={() => setLevelUp(null)} />
        </Enter>
      </View>
    </Modal>
  );
  const rewardModal = (
    <Modal
      supportedOrientations={["landscape"]}
      visible={reward !== null}
      transparent
      animationType="fade"
      onRequestClose={() => setReward(null)}
    >
      <View style={u.scrim}>
        <ScrollView
          style={[u.eventModal, u.dialog]}
          contentContainerStyle={{ padding: 24, gap: 12 }}
        >
          <Text style={u.modalTitle}>Challenge cleared</Text>
          <Text style={u.body}>
            {reward?.xp || reward?.coins
              ? [
                  reward?.xp ? `+${reward.xp} XP` : null,
                  reward?.coins ? `+${reward.coins} coins` : null,
                ]
                  .filter(Boolean)
                  .join("   ·   ")
              : "Reward already collected."}
          </Text>
          {launch?.kind === "daily" && !!dailyTop?.length && (
            <View>
              <Text style={u.fieldLabel}>TODAY’S BEST · FEWEST SHOTS</Text>
              {dailyTop.slice(0, 5).map((r: any, i: number) => (
                <Enter key={i} index={i} style={u.leaderRow}>
                  <Text
                    style={[
                      u.name,
                      r.playerId === player?.id && { color: "#e8c589" },
                    ]}
                  >
                    {i + 1}. {r.name} {flag(r.country)}
                  </Text>
                  <Text style={u.body}>
                    {r.shots} shot{r.shots === 1 ? "" : "s"}
                  </Text>
                </Enter>
              ))}
              {dailyTop.findIndex((r: any) => r.playerId === player?.id) >=
                5 && (
                <Text style={u.body}>
                  You are{" "}
                  {dailyTop.findIndex((r: any) => r.playerId === player?.id) +
                    1}
                  th today.
                </Text>
              )}
            </View>
          )}
          <Action
            label="Back to the club"
            onPress={() => {
              setReward(null);
              leaveGame();
            }}
          />
          <Action
            secondary
            label="Keep practicing"
            onPress={() => setReward(null)}
          />
        </ScrollView>
      </View>
    </Modal>
  );
  if (search && player && !launch)
    return (
      <PageFade token="search" style={{ flex: 1 }}>
        <MatchSearch
          venue={search.venue}
          player={player}
          kind={search.kind}
          code={search.code}
          onCancel={() => setSearch(null)}
        />
      </PageFade>
    );
  if (launch && player)
    return (
      <View style={{ flex: 1 }} pointerEvents="box-none">
        <TableGame
          onExit={
            launch.kind === "online"
              ? () => {
                  const after = online.result?.player;
                  online.leave();
                  if (after) setPlayer(after);
                  // A table that closed while offline brought no balance with it.
                  else
                    void api<Player>("/me")
                      .then(setPlayer)
                      .catch(() => {});
                  leaveGame();
                  setPage("matches");
                }
              : launch.kind === "local"
                ? result
                  ? () => {
                      leaveGame();
                      setPage("matches");
                    }
                  : finishLocal
                : leaveGame
          }
          online={launch.kind === "online"}
          result={result}
          onReveal={setRevealing}
          onPlayAgain={
            launch.kind === "local" && launch.venue
              ? () =>
                  enterLocal(launch.venue!, launch.opponent ? "cpu" : "local")
              : undefined
          }
          competitive={launch.kind === "local" || launch.kind === "online"}
          adFree={!!player.paying}
          exitBusy={busy}
          exitError={toast}
          playerName={player.name}
          playerAvatar={player.avatar}
          playerCountry={player.country}
          playerLevel={player.level}
          playerStats={player.stats}
          modeLabel={
            launch.kind === "local" || launch.kind === "online"
              ? launch.venue?.name || "Match"
              : launch.label || launch.challenge?.name || "LOCAL PRACTICE"
          }
          allowedSkins={catalog!.venues
            .filter((v) => !lockOf(player, v))
            .map((v) => v.skin)}
        />
        {topMessage}
        {rewardModal}
        {levelModal}
        {verificationModal}
        {launch.kind === "lucky" && lucky?.settled && (
          <LuckyCard
            result={lucky.result}
            error={lucky.error}
            onBack={() => {
              setLucky(null);
              leaveGame();
              setHubTab("lucky");
              setPage("daily");
            }}
          />
        )}
      </View>
    );
  if (offline)
    return (
      <TableGame
        onExit={() => setOffline(false)}
        playerName="YOU"
        modeLabel="OFFLINE PRACTICE"
        allowedSkins={[0]}
      />
    );
  // A build older than the server's minimum stops at the entry art, with the store as the way on.
  const outdated = tooOld(
    Platform.OS === "ios" ? config.minBuild?.ios : config.minBuild?.android,
    Application.nativeBuildVersion,
  );
  if (boot || error || outdated)
    return (
      <ImageBackground
        source={entryArt}
        imageStyle={{ width: "100%", height: "100%" }}
        style={u.fill}
        // The native splash is a plain logo; hand over to the art the moment it is on screen.
        onLoadEnd={() => void SplashScreen.hideAsync().catch(() => {})}
      >
        <StatusBar hidden />
        <LinearGradient
          colors={["#07111a40", "#07111a99", "#07111af2"]}
          locations={[0, 0.45, 1]}
          style={u.loading}
        >
          <Text style={u.logoLarge}>
            CUE<Text style={{ color: "#e8c589" }}>MASTER</Text>
          </Text>
          <Text style={u.kicker}>THE WORLD IS YOUR TABLE</Text>
          {boot ? (
            <>
              <ActivityIndicator color="#dfbd7a" style={{ marginTop: 35 }} />
              <Text style={[u.fine, { textAlign: "center", maxWidth: 420 }]}>
                {tip}
              </Text>
              {slowBoot && (
                <Action
                  secondary
                  label="Practice now"
                  onPress={practiceOffline}
                />
              )}
            </>
          ) : outdated ? (
            <>
              <Text style={u.body}>A new version is out.</Text>
              <Action
                label="Update"
                onPress={() =>
                  void Linking.openURL(
                    Platform.OS === "ios"
                      ? "https://apps.apple.com/app/id6833168163"
                      : "https://play.google.com/store/apps/details?id=com.bonhomie.cuemaster",
                  ).catch(() => {})
                }
              />
            </>
          ) : (
            <>
              <Text style={u.body}>{error}</Text>
              <Action label="Try again" onPress={() => void bootstrap()} />
              <Action
                secondary
                label="Practice offline"
                onPress={practiceOffline}
              />
            </>
          )}
        </LinearGradient>
      </ImageBackground>
    );
  const cities = catalog?.venues.length || 14;
  // A phone playing a real rack fills the welcome screen's right side when it fits beside the text.
  const phoneWidth = Math.min(
    480,
    width - insets.right - 24 - (insets.left + (small ? 28 : 56) + 420),
  );
  const showPhone = phoneWidth >= 220;
  if (!player)
    return (
      <View style={u.fill}>
        <StatusBar hidden />
        <ImageBackground
          source={entryArt}
          imageStyle={{ width: "100%", height: "100%" }}
          resizeMode="cover"
          style={u.fill}
        >
          <LinearGradient
            colors={["#081e30f5", "#081e30d9", "#081e3055", "#081e3000"]}
            locations={[0, 0.36, 0.62, 0.85]}
            start={{ x: 0, y: 0.5 }}
            end={{ x: 1, y: 0.5 }}
            style={[
              u.welcome,
              {
                paddingTop: insets.top + (compact ? 14 : 28),
                paddingBottom: insets.bottom + (compact ? 12 : 24),
                paddingLeft: insets.left + (small ? 28 : 56),
              },
            ]}
          >
            <ScrollView
              contentContainerStyle={{
                flexGrow: 1,
                justifyContent: "center",
                maxWidth: 420,
                paddingRight: 24,
              }}
            >
              <View style={u.brandRow}>
                <View style={u.brandBall} />
                <Text style={u.logo}>
                  CUE<Text style={{ color: "#ffd05b" }}>MASTER</Text>
                </Text>
              </View>
              <Text
                accessibilityRole="header"
                style={[u.welcomeTitle, compact && u.welcomeTitleCompact]}
              >
                The world is{"\n"}your table.
              </Text>
              <Text style={u.welcomeKicker}>
                {cities} CITIES · ONLINE 8-BALL
              </Text>
              <Tap
                accessibilityRole="checkbox"
                accessibilityState={{ checked: adult }}
                accessibilityLabel="I am 18 or older"
                onPress={() => setAdult(!adult)}
                style={u.checkRow}
              >
                <Feather
                  name={adult ? "check-square" : "square"}
                  size={22}
                  color={adult ? "#24dbb3" : "#ffd05b"}
                />
                <Text style={u.checkText}>I am 18 or older</Text>
              </Tap>
              <Tap
                accessibilityRole="button"
                accessibilityLabel="Enter as guest"
                accessibilityState={{ disabled: busy }}
                disabled={busy}
                onPress={guest}
                style={({ pressed }) => [
                  u.cta,
                  pressed && { transform: [{ scale: 0.98 }] },
                  busy && { opacity: 0.6 },
                ]}
              >
                <LinearGradient
                  colors={["#ffe08a", "#ffc53d"]}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 0, y: 1 }}
                  style={u.ctaFill}
                >
                  <Text style={u.ctaText}>
                    {busy ? "Opening the club…" : "Play as guest"}
                  </Text>
                  <Feather name="arrow-right" size={20} color="#10233a" />
                </LinearGradient>
              </Tap>
              <Text style={u.fine}>Progress saves on this device.</Text>
              <View style={[u.row, { flexWrap: "wrap", gap: 10 }]}>
                {signIns.google && (
                  <ProviderButton
                    provider="google"
                    onPress={() => login("google")}
                    disabled={busy}
                  />
                )}
                {signIns.apple && (
                  <ProviderButton
                    provider="apple"
                    onPress={() => login("apple")}
                    disabled={busy}
                  />
                )}
              </View>
            </ScrollView>
          </LinearGradient>
          {showPhone && (
            <View
              pointerEvents="none"
              style={[
                u.welcomePhone,
                {
                  right: insets.right + 24,
                  top: insets.top + (width >= 780 ? 64 : 20),
                  bottom: insets.bottom + 20,
                },
              ]}
            >
              <PhonePreview width={phoneWidth} />
            </View>
          )}
          {width >= 780 && (
            <View
              style={[
                u.welcomeChips,
                { top: insets.top + 22, right: insets.right + 22 },
              ]}
              accessible
              accessibilityLabel="Play for your flag. Win to open each city. Every shot refereed."
            >
              {[
                ["flag", "Play for your flag"],
                ["unlock", "Win to open each city"],
                ["shield", "Every shot refereed"],
              ].map(([icon, label]) => (
                <View key={label} style={u.welcomeChip}>
                  <Feather name={icon as any} size={13} color="#ffd05b" />
                  <Text style={u.welcomeChipText}>{label}</Text>
                </View>
              ))}
            </View>
          )}
        </ImageBackground>
        {topMessage}
      </View>
    );
  return (
    // Coming back from a match or the queue fades the club in instead of cutting to it.
    <PageFade
      token="club"
      style={{ flex: 1, justifyContent: "center", backgroundColor: "#060c13" }}
    >
      <View
        style={[
          u.shell,
          {
            width: "100%",
            height: Math.min(height, (width * 9) / 16),
          },
        ]}
      >
        <Image
          source={clubRoom}
          resizeMode="cover"
          style={[StyleSheet.absoluteFill, { width: "100%", height: "100%" }]}
        />
        <LinearGradient
          colors={["#07151033", "#08191112", "#04110d88"]}
          style={StyleSheet.absoluteFill}
        />
        {/* Vignette: dark edges, lit centre, so the room reads as a lamp-lit space
            rather than a flat backdrop. Two crossed gradients beat a blurred PNG. */}
        <LinearGradient
          pointerEvents="none"
          colors={["#020a10cc", "#020a1000", "#020a1000", "#020a10cc"]}
          locations={[0, 0.22, 0.78, 1]}
          start={{ x: 0, y: 0.5 }}
          end={{ x: 1, y: 0.5 }}
          style={StyleSheet.absoluteFill}
        />
        <LinearGradient
          pointerEvents="none"
          colors={["#020a10a8", "#020a1000", "#020a10d8"]}
          locations={[0, 0.42, 1]}
          style={StyleSheet.absoluteFill}
        />
        <StatusBar hidden />
        <View
          style={[
            u.topbar,
            {
              height: 56 + insets.top,
              paddingTop: insets.top,
              paddingLeft: 18 + insets.left,
              paddingRight: 18 + insets.right,
              backgroundColor: "#081512df",
              borderBottomColor: "#dcc28c30",
            },
          ]}
        >
          <PlayerBadge
            player={player}
            selected={page === "profile"}
            compact={small}
            onPress={() => setPage("profile")}
          />
          {page === "home" ? (
            <Text style={u.logoMini}>
              CUE<Text style={{ color: "#ffd05b" }}>MASTER</Text>
            </Text>
          ) : (
            <Press
              accessibilityRole="button"
              accessibilityLabel="Home"
              onPress={() => setPage("home")}
              style={u.backPill}
            >
              <Feather name="chevron-left" size={18} color="#fffdf3" />
              <Text style={u.backText}>{TITLES[page] || "Home"}</Text>
            </Press>
          )}
          <View style={[u.topRight, { gap: 10 }]}>
            <CurrencyPill
              kind="rubies"
              value={player.rubies || 0}
              onPlus={() => {
                showShop("rubies");
              }}
            />
            <CurrencyPill
              kind="coins"
              value={player.coins}
              onPlus={() => {
                showShop("coins");
              }}
            />
            <IconButton
              icon="menu"
              label="More"
              selected={page === "more"}
              onPress={() => setPage(page === "more" ? "home" : "more")}
            />
          </View>
        </View>
        <PageFade
          token={page}
          style={{
            flex: 1,
            minHeight: 0,
            paddingLeft: insets.left,
            paddingRight: insets.right,
            paddingBottom: Math.max(insets.bottom, 14),
          }}
        >
          {page === "daily" ? (
            <DailyHub
              key={hubTab}
              player={player}
              onPlayer={setPlayer}
              initialTab={hubTab}
              onClose={() => setPage("home")}
              onBuyPremium={
                sells
                  ? () => {
                      showShop("offers");
                    }
                  : undefined
              }
              onLucky={startLucky}
            />
          ) : page === "shop" ? (
            <Shop
              key={shopTab}
              player={player}
              onPlayer={setPlayer}
              initialTab={shopTab}
              onClose={() => setPage(shopFrom)}
            />
          ) : page === "leaderboard" || page === "blocked" ? (
            <AccountCenter
              key={page}
              area={page}
              player={player}
              onClose={() =>
                setPage(page === "leaderboard" ? "more" : "settings")
              }
            />
          ) : page === "cues" ? (
            <CueShop
              player={player}
              busy={busy}
              onClose={() => setPage("home")}
              onEquip={(cueId, currency) =>
                work(async () => {
                  setPlayer(
                    await api<Player>("/me/cue", "POST", { cueId, currency }),
                  );
                  setToast("Cue equipped.");
                })
              }
            />
          ) : page === "matches" ? (
            <MatchVenues
              key={venueMode}
              initialMode={venueMode}
              venues={catalog!.venues}
              player={player}
              busy={busy}
              onEnter={(v, mode) => {
                setToast("");
                if (mode === "local" || mode === "cpu")
                  void enterLocal(v, mode);
                else
                  setSearch({
                    venue: v,
                    kind: mode === "friend" ? "host" : "queue",
                  });
              }}
              onJoin={() => setSearch({ venue: null, kind: "join" })}
              onClose={() => setPage("home")}
            />
          ) : page === "more" ? (
            <MorePage
              player={player}
              onOpen={(target) => {
                setPage(target);
              }}
            />
          ) : page === "leagues" ? (
            <Leagues
              onPlay={() => {
                setVenueMode("online");
                setPage("matches");
              }}
            />
          ) : page === "help" ? (
            <HowToPlay />
          ) : page === "invite" ? (
            <ScrollView contentContainerStyle={u.invitePage}>
              <InviteCard onPlayer={setPlayer} />
            </ScrollView>
          ) : page !== "profile" && page !== "settings" ? (
            <Lobby
              key={page}
              page={page}
              player={player}
              catalog={catalog!}
              selected={selected!}
              busy={busy}
              canBuy={sells}
              onPage={setPage}
              onPlay={(mode) => {
                setVenueMode(mode || "online");
                setPage("matches");
              }}
              onCues={() => setPage("cues")}
              onFree={() => openGame({ kind: "free", drill: "open" })}
              onEquip={equip}
              onChallenge={startChallenge}
              onDaily={startDaily}
              onEvent={viewEvent}
              onHub={(tab) => {
                setHubTab(tab);
                setPage("daily");
              }}
              onShop={() => {
                showShop("offers");
              }}
              onMore={() => setPage("more")}
            />
          ) : (
            <ScrollView
              style={u.content}
              contentContainerStyle={[u.contentInner, { padding: 20 }]}
            >
              {page === "profile" && (
                <>
                  <Text style={u.heading}>Player profile</Text>
                  <View
                    style={[
                      u.row,
                      { alignItems: "flex-start", flexWrap: "wrap" },
                    ]}
                  >
                    <View style={[u.feature, { flex: 1, minWidth: 240 }]}>
                      <View style={u.row}>
                        <Avatar
                          id={player.avatar}
                          size={88}
                          mine
                          style={u.profileAvatar}
                        />
                        <View>
                          <Text style={u.cardTitle}>
                            {player.name} {flag(player.country)}
                          </Text>
                          <Text style={u.body}>
                            Level {player.level} ·{" "}
                            {player.guest
                              ? "Guest player"
                              : "Connected account"}
                          </Text>
                          <Text style={u.rewardText}>{player.xp} XP</Text>
                        </View>
                      </View>
                      <View style={u.progressTrack}>
                        <View
                          style={[
                            u.progressFill,
                            { width: `${player.xp % 100}%` },
                          ]}
                        />
                      </View>
                      <View style={u.stats}>
                        <View>
                          <Text style={u.statValue}>
                            {player.stats.finishes}
                          </Text>
                          <Text style={u.fine}>CHALLENGES</Text>
                        </View>
                        <View>
                          <Text style={u.statValue}>
                            {
                              catalog!.venues.filter((v) => !lockOf(player, v))
                                .length
                            }
                          </Text>
                          <Text style={u.fine}>TABLES OPEN</Text>
                        </View>
                        <View>
                          <Text style={u.statValue}>{money(player.coins)}</Text>
                          <Text style={u.fine}>COINS</Text>
                        </View>
                      </View>
                      <Performance player={player} />
                      <Text style={u.fieldLabel}>PLAYER NAME</Text>
                      <TextInput
                        accessibilityLabel="Player name"
                        value={name}
                        onChangeText={setName}
                        maxLength={24}
                        style={u.input}
                      />
                      <Text style={u.fieldLabel}>
                        COUNTRY · TWO-LETTER CODE
                      </Text>
                      <TextInput
                        accessibilityLabel="Country code"
                        value={country}
                        onChangeText={(v) => setCountry(v.toUpperCase())}
                        maxLength={2}
                        autoCapitalize="characters"
                        placeholder="NG, US, GB…"
                        placeholderTextColor="#65758a"
                        style={u.input}
                      />
                      <Text style={u.fieldLabel}>AVATAR</Text>
                      <ScrollView
                        horizontal
                        showsHorizontalScrollIndicator={false}
                        contentContainerStyle={{ gap: 14, paddingVertical: 2 }}
                      >
                        {Array.from({ length: AVATAR_COUNT }, (_, i) => (
                          <Tap
                            accessibilityRole="button"
                            accessibilityLabel={`Choose avatar ${i + 1}`}
                            accessibilityState={{ selected: avatar === i }}
                            key={i}
                            onPress={() => setAvatar(i)}
                            style={[
                              u.avatarChoice,
                              avatar === i && { borderColor: "#e0be81" },
                            ]}
                          >
                            <Avatar id={i} size={56} />
                          </Tap>
                        ))}
                      </ScrollView>
                      <View
                        style={[
                          u.row,
                          {
                            alignItems: "center",
                            flexWrap: "wrap",
                            marginTop: 12,
                          },
                        ]}
                      >
                        {customAvatar && <Avatar id={avatar} size={56} mine />}
                        <Action
                          secondary
                          label={customAvatar ? "Change photo" : "Use my photo"}
                          disabled={busy}
                          onPress={() =>
                            work(async () => {
                              if (await pickCustomAvatar())
                                setToast("Only you see your photo.");
                            })
                          }
                        />
                        {customAvatar && (
                          <Action
                            secondary
                            label="Remove photo"
                            disabled={busy}
                            onPress={() => work(clearCustomAvatar)}
                          />
                        )}
                      </View>
                      <Action
                        label="Save profile"
                        disabled={busy}
                        onPress={() =>
                          work(async () => {
                            setPlayer(
                              await api<Player>("/me", "PATCH", {
                                name,
                                country,
                                avatar,
                              }),
                            );
                            setToast("Profile saved.");
                          })
                        }
                      />
                    </View>
                  </View>
                </>
              )}
              {page === "settings" && (
                <View
                  style={[
                    u.row,
                    { alignItems: "flex-start", flexWrap: "wrap" },
                  ]}
                >
                  <View style={[u.feature, { flex: 1, minWidth: 240 }]}>
                    <Text style={u.cardTitle}>Sound & play</Text>
                    <NavRow
                      icon="move"
                      label="Drag cue to aim"
                      detail={
                        session.directCue
                          ? "On · Touch the stick and rotate it"
                          : "Off · Use the aim wheel or tap the cloth"
                      }
                      onPress={() => setDirectCue(!session.directCue)}
                    />
                    <NavRow
                      icon={session.sound ? "volume-2" : "volume-x"}
                      label="Sound effects"
                      detail={session.sound ? "On" : "Off"}
                      onPress={() => setSound(!session.sound)}
                    />
                    <NavRow
                      icon="bell"
                      label="Reminders"
                      detail="Free coins and daily streaks"
                      onPress={() =>
                        void enableReminders().then((on) =>
                          setToast(
                            on
                              ? "Reminders are on."
                              : "Reminders are off in your phone's settings.",
                          ),
                        )
                      }
                    />
                    <NavRow
                      icon="slash"
                      label="Blocked players"
                      detail="Players hidden from your leaderboards"
                      onPress={() => setPage("blocked")}
                    />
                  </View>
                  <View style={[u.feature, { flex: 1, minWidth: 240 }]}>
                    {player.guest && anySignIn && (
                      <>
                        <Text style={u.cardTitle}>Keep your progress.</Text>
                        <Text style={u.body}>
                          Connect an account to keep this profile on any phone.
                        </Text>
                      </>
                    )}
                    <View style={{ gap: 10, marginTop: 16 }}>
                      {signIns.google && (
                        <ProviderButton
                          provider="google"
                          connected={player.providers.includes("google")}
                          disabled={busy}
                          onPress={() => login("google")}
                        />
                      )}
                      {signIns.apple && (
                        <ProviderButton
                          provider="apple"
                          connected={player.providers.includes("apple")}
                          disabled={busy}
                          onPress={() => login("apple")}
                        />
                      )}
                    </View>
                    {anySignIn && <View style={u.divider} />}
                    {player.guest && (
                      <Text style={u.body}>
                        Signing out ends this guest profile for good.
                      </Text>
                    )}
                    <Action
                      secondary
                      label="Sign out"
                      disabled={busy}
                      onPress={() =>
                        work(async () => {
                          try {
                            await api("/auth/logout", "POST");
                          } catch (e) {
                            if (!(e instanceof ApiError && e.status === 401))
                              throw e;
                          }
                          await clearToken();
                          setPlayer(null);
                          setAdult(false);
                        })
                      }
                    />
                    <NavRow
                      danger
                      icon="trash-2"
                      label="Delete account"
                      detail="Permanent. Removes your profile and progress."
                      onPress={() => {
                        setDeleteText("");
                        setDeleting(true);
                      }}
                    />
                    <View style={u.divider} />
                    <Text style={u.cardTitle}>Legal & support</Text>
                    <NavRow
                      icon="shield"
                      label="Privacy policy"
                      url={config.urls?.privacy}
                    />
                    <NavRow
                      icon="file-text"
                      label="Terms of service"
                      url={config.urls?.terms}
                    />
                    {adPrivacy && (
                      <NavRow
                        icon="sliders"
                        label="Ad privacy options"
                        onPress={() => void showAdPrivacyOptions()}
                      />
                    )}
                    <NavRow
                      icon="life-buoy"
                      label="Support"
                      url={config.urls?.support}
                    />
                    <NavRow
                      icon="external-link"
                      label="Delete your account on the web"
                      url={config.urls?.deleteAccount}
                    />
                    <Text style={u.fine}>
                      CUEMASTER {version} · COINS ARE VIRTUAL ITEMS, NOT MONEY
                    </Text>
                  </View>
                </View>
              )}
            </ScrollView>
          )}
        </PageFade>
        {topMessage}
        <Modal
          supportedOrientations={["landscape"]}
          visible={!!abandoned}
          transparent
          animationType="fade"
          onRequestClose={() => setAbandoned(null)}
        >
          <View style={u.scrim}>
            <View style={[u.eventModal, u.dialog]}>
              <Text style={u.modalTitle}>Rack still open</Text>
              <Text style={u.body}>
                {abandoned?.actions
                  ? "Pick it up where you left it. Quitting counts as a loss."
                  : "This phone has no record of it. Quitting counts as a loss."}
              </Text>
              {abandoned?.actions ? (
                <Action
                  label="Continue"
                  disabled={busy}
                  onPress={() => resumeLocal(abandoned)}
                />
              ) : (
                <Action
                  label="Keep it open"
                  secondary
                  onPress={() => setAbandoned(null)}
                />
              )}
              <Action
                label="Quit it"
                disabled={busy}
                onPress={() =>
                  work(async () => {
                    const r = await api(
                      `/local-matches/${abandoned.id}/finish`,
                      "POST",
                      { outcome: "forfeit" },
                    );
                    setPlayer(r.player);
                    void AsyncStorage.removeItem(rackKey(abandoned.id)).catch(
                      () => {},
                    );
                    setAbandoned(null);
                    entryRequest.current = null;
                  })
                }
              />
            </View>
          </View>
        </Modal>
        {rewardModal}
        {levelModal}
        <Welcome
          player={player}
          visible={naming}
          onDone={(p) => {
            if (p) setPlayer(p);
            setNaming(false);
          }}
        />
        <Modal
          supportedOrientations={["landscape"]}
          transparent
          visible={locked !== null}
          animationType="fade"
          onRequestClose={() => setLocked(null)}
        >
          <View style={u.scrim}>
            <ScrollView
              style={[u.eventModal, u.dialog]}
              contentContainerStyle={{ padding: 24, gap: 12 }}
            >
              <Image
                source={locked ? venueArt[locked.id] : welcome}
                style={u.modalImage}
              />
              <Tag gold>
                {locked && player.level < locked.level
                  ? `LEVEL ${locked.level}`
                  : "LOCKED"}
              </Tag>
              <Text style={u.modalTitle}>{locked?.name}</Text>
              {locked && player.level < locked.level ? (
                <Text style={u.body}>
                  Earn {Math.max(0, (locked.level - 1) * 100 - player.xp)} more
                  XP.
                </Text>
              ) : (
                <Text style={u.body}>
                  {locked ? lockOf(player, locked) : ""}.
                </Text>
              )}
              <Action
                label={
                  locked && player.level < locked.level
                    ? "Visit practice lab"
                    : "Play to unlock"
                }
                onPress={() => {
                  setLocked(null);
                  if (locked && player.level < locked.level)
                    setPage("practice");
                  else {
                    setVenueMode("cpu");
                    setPage("matches");
                  }
                }}
              />
              <Action secondary label="Close" onPress={() => setLocked(null)} />
            </ScrollView>
          </View>
        </Modal>
        <Modal
          supportedOrientations={["landscape"]}
          transparent
          visible={event !== null}
          animationType="fade"
          onRequestClose={closeEvent}
        >
          <View style={u.scrim}>
            <ScrollView
              style={[u.eventModal, u.dialog]}
              contentContainerStyle={{ padding: 26, gap: 14 }}
            >
              <View style={u.between}>
                <Tag gold={availability === "Open"}>
                  {availability.toUpperCase()}
                </Tag>
                <Tap
                  accessibilityRole="button"
                  accessibilityLabel="Close event"
                  onPress={closeEvent}
                  style={u.close}
                >
                  <Text style={{ color: "#fff", fontSize: 24 }}>×</Text>
                </Tap>
              </View>
              <Text style={u.modalTitle}>{event?.name}</Text>
              <Text style={u.rewardText}>{event?.prize}</Text>
              <Text style={u.body}>{event?.description}</Text>
              {event?.maxPlayers && (
                <Text style={u.body}>
                  {event.registered || 0} / {event.maxPlayers} players · Free
                  entry
                </Text>
              )}
              {event?.startsAt && (
                <Text style={u.body}>
                  Starts {new Date(event.startsAt).toLocaleString()}
                </Text>
              )}
              {event?.endsAt && (
                <Text style={u.body}>
                  Ends {new Date(event.endsAt).toLocaleString()}
                </Text>
              )}
              {event?.placements?.map((p) => (
                <Text key={p.position} style={u.body}>
                  #{p.position} · {p.amount.toLocaleString()} coins ·{" "}
                  {p.rubies || 0} rubies
                </Text>
              ))}
              <Text style={u.fieldLabel}>EVENT RULES</Text>
              {event?.rules.map((r, i) => (
                <Text key={r} style={u.body}>
                  {i + 1}. {r}
                </Text>
              ))}
              {!!joinError && (
                <Text accessibilityRole="alert" style={u.body}>
                  {joinError}
                </Text>
              )}
              {event && availability === "Open" ? (
                <>
                  <Tap
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: rules }}
                    accessibilityLabel="Accept event rules"
                    onPress={() => setRules(!rules)}
                    style={u.checkRow}
                  >
                    <Text style={u.checkbox}>{rules ? "☑" : "□"}</Text>
                    <Text style={u.body}>
                      I’ve read and accept these event rules.
                    </Text>
                  </Tap>
                  <Action
                    label={
                      eventDetail?.entry ? "Play again" : "Enter free challenge"
                    }
                    disabled={
                      busy || !rules || !eventDetail || !!eventDetail.error
                    }
                    onPress={enterEvent}
                  />
                </>
              ) : (
                <View style={u.announcement}>
                  <Text style={u.body}>
                    {availability === "Full"
                      ? "All places are taken."
                      : availability === "Paused"
                        ? "Registration is paused."
                        : availability === "Upcoming"
                          ? "Registration opens at the start time."
                          : "Registration is closed."}
                  </Text>
                </View>
              )}
              <Text style={u.fieldLabel}>VERIFIED LEADERBOARD</Text>
              {!eventDetail ? (
                <ActivityIndicator color="#d6b675" />
              ) : eventDetail.error ? (
                <>
                  <Text style={u.body}>{eventDetail.error}</Text>
                  <Action
                    secondary
                    label="Retry"
                    onPress={() => event && viewEvent(event)}
                  />
                </>
              ) : eventDetail.leaderboard.length ? (
                eventDetail.leaderboard.map((r: any, i: number) => (
                  <View key={i} style={u.leaderRow}>
                    <Text style={u.name}>
                      {i + 1}. {r.name} {flag(r.country)}
                    </Text>
                    <Text style={u.body}>
                      {r.shots} shot{r.shots === 1 ? "" : "s"}
                    </Text>
                  </View>
                ))
              ) : (
                <Text style={u.body}>No verified scores yet.</Text>
              )}
            </ScrollView>
          </View>
        </Modal>
        <Modal
          supportedOrientations={["landscape"]}
          transparent
          visible={deleting}
          animationType="fade"
          onRequestClose={() => setDeleting(false)}
        >
          <View style={u.scrim}>
            <ScrollView
              style={[u.eventModal, u.dialog]}
              contentContainerStyle={{ padding: 24, gap: 12 }}
            >
              <Text style={u.modalTitle}>Delete your account?</Text>
              <Text style={u.body}>
                Your profile, progress and event entries will be permanently
                deleted. Type DELETE to confirm.
              </Text>
              <TextInput
                accessibilityLabel="Delete confirmation"
                value={deleteText}
                onChangeText={setDeleteText}
                autoCapitalize="characters"
                style={u.input}
              />
              <Action
                label="Permanently delete account"
                disabled={deleteText !== "DELETE" || busy}
                onPress={() =>
                  work(async () => {
                    await api("/me", "DELETE", { confirm: "DELETE" });
                    await clearToken();
                    setDeleting(false);
                    setPlayer(null);
                    setAdult(false);
                  })
                }
              />
              <Action
                secondary
                label="Keep my account"
                onPress={() => setDeleting(false)}
              />
            </ScrollView>
          </View>
        </Modal>
      </View>
    </PageFade>
  );
}
const version = Constants.expoConfig?.version || "";
/** What the back pill in the top bar says on each page. */
const TITLES: Partial<Record<Page, string>> = {
  tables: "Tables",
  practice: "Practice",
  events: "Tournaments",
  profile: "Profile",
  matches: "Play",
  cues: "Cues",
  leaderboard: "Leaderboard",
  blocked: "Blocked players",
  shop: "Shop",
  daily: "Daily rewards",
  more: "More",
  settings: "Settings",
  help: "How to play",
  leagues: "Leagues",
  invite: "Invite friends",
};
const u = StyleSheet.create({
  logoMini: {
    color: "#fffdf3",
    fontSize: 15,
    fontWeight: "900",
    letterSpacing: 3,
  },
  backPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    height: 36,
    paddingLeft: 8,
    paddingRight: 14,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: "#ffffff26",
    backgroundColor: "#04121dd9",
  },
  backText: { color: "#fffdf3", fontSize: 13, fontWeight: "800" },
  invitePage: {
    padding: 20,
    maxWidth: 560,
    width: "100%",
    alignSelf: "center",
  },
  navRow: {
    minHeight: 52,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#ffffff1c",
    backgroundColor: "#081724b0",
  },
  navChip: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: "#ffffff1f",
    backgroundColor: "#0d2536",
  },
  navLabel: { color: "#eaf2f8", fontSize: 14, fontWeight: "700" },
  navDetail: { color: "#90aabd", fontSize: 11, marginTop: 2 },
  fill: { flex: 1, backgroundColor: "#101815" },
  // No flex here: the club shell is explicitly sized. flex:1 sets flexBasis 0 (web collapses the
  // box) and the "auto" override that used to fix that collapses it on native instead.
  shell: { backgroundColor: "#101815", overflow: "hidden" },
  loading: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 14,
    padding: 30,
  },
  logoLarge: {
    fontSize: 44,
    fontWeight: "900",
    letterSpacing: 5,
    color: "#f3f4ef",
  },
  logo: {
    fontSize: 22,
    fontWeight: "900",
    letterSpacing: 2.5,
    color: "#f3f4ef",
  },
  kicker: {
    color: "#d4e8f6",
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 1.7,
  },
  welcome: { flex: 1 },
  brandRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  brandBall: {
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: "#fffdf3",
    borderWidth: 3,
    borderColor: "#ffd05b",
  },
  welcomeTitle: {
    fontSize: 46,
    lineHeight: 50,
    fontWeight: "900",
    letterSpacing: -1.5,
    color: "#fffdf3",
    marginTop: 22,
  },
  welcomeTitleCompact: { fontSize: 34, lineHeight: 38, marginTop: 12 },
  welcomeKicker: {
    color: "#ffd05b",
    fontSize: 13,
    fontWeight: "800",
    letterSpacing: 2.4,
    marginTop: 8,
    marginBottom: 10,
  },
  checkText: { color: "#fffdf3", fontSize: 15, fontWeight: "600" },
  cta: {
    borderRadius: 12,
    overflow: "hidden",
    marginTop: 2,
    boxShadow: "0 6px 18px #ffc53d40",
  },
  ctaFill: {
    minHeight: 52,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    paddingHorizontal: 22,
  },
  ctaText: { fontSize: 17, fontWeight: "900", color: "#10233a" },
  welcomeChips: { position: "absolute", flexDirection: "row", gap: 8 },
  welcomePhone: { position: "absolute", justifyContent: "center" },
  welcomeChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 20,
    backgroundColor: "#081e30b3",
    borderWidth: 1,
    borderColor: "#ffffff22",
  },
  welcomeChipText: { color: "#fffdf3", fontSize: 12, fontWeight: "700" },
  body: { color: "#d4e8f6", fontSize: 12, lineHeight: 19 },
  fine: { color: "#d4e8f6", fontSize: 12, lineHeight: 16, marginTop: 8 },
  checkRow: {
    flexDirection: "row",
    gap: 10,
    alignItems: "center",
    minHeight: 44,
    marginBottom: 4,
  },
  checkbox: { fontSize: 23, color: "#ffd05b" },
  row: { flexDirection: "row", gap: 14 },
  action: {
    minHeight: 44,
    paddingHorizontal: 20,
    paddingVertical: 13,
    borderRadius: 9,
    backgroundColor: "#e1c18a",
    justifyContent: "center",
    alignItems: "center",
    marginTop: 8,
  },
  secondary: {
    backgroundColor: "#1a2b3b",
    borderWidth: 1,
    borderColor: "#314456",
  },
  actionText: {
    fontSize: 11,
    fontWeight: "800",
    letterSpacing: 0.4,
    color: "#122230",
  },
  topbar: {
    height: 76,
    paddingHorizontal: 26,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    borderBottomWidth: 1,
    borderBottomColor: "#1b2c3c",
  },
  topRight: { flexDirection: "row", alignItems: "center", gap: 25 },
  currency: { flexDirection: "row", alignItems: "center", gap: 5 },
  levelCard: { maxWidth: 340, padding: 20, gap: 12, alignItems: "center" },
  levelBadge: {
    width: 104,
    height: 104,
    borderRadius: 52,
    borderWidth: 2,
    borderColor: "#ffd05b",
    backgroundColor: "#ffd05b1f",
    alignItems: "center",
    justifyContent: "center",
  },
  levelNumber: { color: "#ffd05b", fontSize: 44, fontWeight: "900" },
  rubies: { color: "#ffd7db", fontSize: 15, fontWeight: "800" },
  coins: { color: "#ffd05b", fontSize: 14, fontWeight: "700" },
  identity: {
    flexDirection: "row",
    gap: 10,
    alignItems: "center",
    minHeight: 44,
  },
  avatar: {
    width: 40,
    height: 40,
    backgroundColor: "#254338",
    borderRadius: 20,
    borderWidth: 1,
    borderColor: "#4f7163",
  },
  name: { fontSize: 12, fontWeight: "700", color: "#ecf1f6" },
  content: { flex: 1 },
  contentInner: {
    padding: 30,
    paddingBottom: 40,
    maxWidth: 1500,
    width: "100%",
    alignSelf: "center",
  },
  sectionHead: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 18,
    gap: 10,
  },
  heading: {
    fontSize: 28,
    fontWeight: "700",
    color: "#eff3f4",
    letterSpacing: -0.7,
    marginVertical: 9,
  },
  subheading: { fontSize: 19, fontWeight: "700", color: "#eff3f4" },
  hero: {
    overflow: "hidden",
    borderRadius: 20,
    borderWidth: 1,
    borderColor: "#344656",
  },
  heroShade: { flex: 1, padding: 28, gap: 12 },
  heroTitle: {
    fontSize: 42,
    lineHeight: 47,
    fontWeight: "800",
    letterSpacing: -1.2,
    color: "#f5f2e8",
  },
  heroCopy: { color: "#a9bdcc", fontSize: 12 },
  tag: {
    fontSize: 10,
    fontWeight: "800",
    letterSpacing: 0.9,
    color: "#98d5c4",
    backgroundColor: "#49a58717",
    alignSelf: "flex-start",
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: 5,
    overflow: "hidden",
  },
  feature: {
    padding: 22,
    borderRadius: 15,
    backgroundColor: "#18231f",
    borderWidth: 1,
    borderColor: "#263a49",
    gap: 8,
  },
  cardTitle: {
    fontSize: 18,
    fontWeight: "700",
    color: "#edf2f5",
    marginTop: 7,
    marginBottom: 4,
  },
  link: { fontSize: 11, fontWeight: "700", color: "#d8be8e", marginTop: 8 },
  eventBanner: {
    padding: 24,
    backgroundColor: "#16252f",
    borderWidth: 1,
    borderColor: "#465047",
    borderRadius: 16,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  eventSymbol: { fontSize: 47, color: "#c8ad77" },
  progressTrack: {
    height: 5,
    borderRadius: 5,
    overflow: "hidden",
    backgroundColor: "#263544",
    marginTop: 18,
    marginBottom: 8,
  },
  progressFill: { height: 5, backgroundColor: "#d4ba81" },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 16, marginVertical: 24 },
  tableCard: {
    borderWidth: 1,
    borderColor: "#293d4c",
    borderRadius: 15,
    overflow: "hidden",
    backgroundColor: "#122230",
  },
  tableImage: { width: "100%", height: 150 },
  cardPad: { padding: 15 },
  between: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  challengeCard: {
    padding: 19,
    backgroundColor: "#18231f",
    borderRadius: 15,
    borderWidth: 1,
    borderColor: "#2c3d4b",
  },
  challengeNo: { fontSize: 30, fontWeight: "300", color: "#496374" },
  rewardText: {
    color: "#e2c68e",
    fontSize: 12,
    fontWeight: "600",
    marginVertical: 12,
  },
  eventCard: {
    padding: 23,
    borderWidth: 1,
    borderColor: "#304352",
    backgroundColor: "#202b26",
    borderRadius: 16,
  },
  eventTitle: {
    fontSize: 27,
    fontWeight: "700",
    color: "#f2efdf",
    marginVertical: 10,
  },
  profileAvatar: {
    width: 88,
    height: 88,
    borderRadius: 44,
    backgroundColor: "#274437",
  },
  stats: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginVertical: 18,
  },
  statValue: { fontSize: 25, fontWeight: "700", color: "#eef2f5" },
  fieldLabel: {
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 1,
    color: "#8fa8bb",
    marginTop: 15,
  },
  input: {
    minHeight: 44,
    borderWidth: 1,
    borderColor: "#3c5264",
    backgroundColor: "#111c17",
    borderRadius: 8,
    paddingHorizontal: 13,
    color: "#eef3f8",
    fontSize: 14,
    marginTop: 8,
  },
  avatarChoice: {
    borderWidth: 2,
    borderColor: "#2b4254",
    borderRadius: 30,
    backgroundColor: "#26352d",
    marginTop: 8,
  },
  divider: { height: 1, backgroundColor: "#2c3e4d", marginVertical: 20 },
  danger: {
    color: "#e8a291",
    fontSize: 12,
    marginTop: 18,
    paddingVertical: 12,
  },
  toast: {
    position: "absolute",
    bottom: 18,
    left: 25,
    right: 25,
    backgroundColor: "#243d4df5",
    borderWidth: 1,
    borderColor: "#628394",
    borderRadius: 12,
    paddingLeft: 16,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    zIndex: 100,
  },
  toastText: { color: "#f2f4ec", fontSize: 12, lineHeight: 18, flex: 1 },
  scrim: {
    flex: 1,
    backgroundColor: "#02070dc9",
    justifyContent: "center",
    alignItems: "center",
    padding: 18,
  },
  modal: {
    backgroundColor: "#202b26",
    borderWidth: 1,
    borderColor: "#415868",
    padding: 18,
    borderRadius: 16,
    width: "100%",
    maxWidth: 320,
    gap: 12,
    maxHeight: "95%",
  },
  modalTitle: { color: "#f5f2e7", fontSize: 22, fontWeight: "700" },
  modalImage: { height: 130, width: "100%", borderRadius: 12 },
  dialog: { padding: 16, gap: 10 },
  eventModal: {
    backgroundColor: "#202b26",
    borderWidth: 1,
    borderColor: "#415868",
    borderRadius: 20,
    width: "100%",
    maxWidth: 340,
    maxHeight: "92%",
    flexGrow: 0,
  },
  close: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  leaderRow: {
    paddingVertical: 13,
    borderBottomWidth: 1,
    borderBottomColor: "#2a4253",
    flexDirection: "row",
    justifyContent: "space-between",
  },
  announcement: {
    padding: 16,
    borderRadius: 10,
    backgroundColor: "#d4b06b15",
    marginVertical: 8,
  },
});
