import { Platform } from "react-native";
import { API, sessionToken, Player, Venue } from "../app/api";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { session, Action, TableState, devAdopt } from "./session";
import { RULES_KNOWN } from "./progress";

/**
 * The phone's half of an online match: one socket to the server's referee, and the glue that
 * feeds the opponent's moves into the shared session. The table logic itself lives in
 * `Session.updateRemote`; this file only moves messages.
 */
export type Profile = {
  id: string;
  name: string;
  country: string;
  avatar: number;
  level: number;
  trophies: number;
  wins: number;
  matches: number;
};
export type OnlineMatch = {
  id: string;
  seat: number;
  venue: Venue;
  private: boolean;
  opponent: Profile;
  cues: string[];
  introUntil: number;
  /** What this player paid in, what the winner takes (0 when free), and the balance left. */
  entry: number;
  pot: number;
  coins?: number;
};
export type OnlineResult = {
  won: boolean;
  draw: boolean;
  reason: string;
  trophies: number;
  xp: number;
  pot: number;
  refunded: number;
  crate: { name: string; tier: string } | null;
  player: Player | null;
  revealAt: number;
};
type Status =
  "idle" | "connecting" | "queued" | "room" | "playing" | "ended" | "offline";

const socketUrl = () => API.replace(/^http/, "ws") + "/live";
/** At a table the phone pings every PING_MS; a round trip past SLOW_MS is a slow link, and no
 * reply within DEAD_MS is a dead socket the phone has not noticed yet. */
const PING_MS = 3000,
  SLOW_MS = 1500,
  DEAD_MS = 8000;
/** The address each platform itself checks for internet, so a probe adds no one new. */
const PROBE =
  Platform.OS === "ios"
    ? "https://captive.apple.com/hotspot-detect.html"
    : "https://connectivitycheck.gstatic.com/generate_204";

/** Set while this phone sits at a live table, so a relaunch can sign back in to it. */
const LIVE_KEY = "online.liveMatch";
const remember = (id: string | null) =>
  void (
    id
      ? AsyncStorage.setItem(LIVE_KEY, JSON.stringify({ id, at: Date.now() }))
      : AsyncStorage.removeItem(LIVE_KEY)
  ).catch(() => {});

class Online {
  status: Status = "idle";
  online = 0;
  error = "";
  roomCode = "";
  venueId = "";
  match: OnlineMatch | null = null;
  result: OnlineResult | null = null;
  /** When the opponent dropped, the time their seat is forfeited; 0 while they are here. */
  opponentAwayUntil = 0;
  opponentLeft = false;
  /** At a table, whose link is in trouble, so a player never blames the game for a network:
   * this phone's socket is down (reconnecting) or slow, the phone has no internet at all, or the
   * server says the opponent's pings are slow or have stopped. */
  netDown = false;
  netSlow = false;
  noInternet = false;
  opponentSlow = false;
  rematchOffered = false;
  rematchAsked = false;
  /** The canned lines, then the emoji reactions from `emojiFrom` on, as the server lists them. */
  emotes: string[] = [];
  emojiFrom = 0;
  bubble: { mine: boolean; text: string; at: number } | null = null;
  private ws: WebSocket | null = null;
  private ready: Promise<void> | null = null;
  private retry = 0;
  private tables = 0;
  private aimTimer: ReturnType<typeof setInterval> | null = null;
  private netTimer: ReturnType<typeof setInterval> | null = null;
  private pingAt = 0;
  private lastTick = 0;
  private rtt = 0;
  private lastAim = "";
  revision = 0;
  private listeners = new Set<() => void>();
  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };
  snapshot = () => this.revision;
  private notify() {
    this.revision++;
    this.listeners.forEach((f) => f());
  }
  private send(m: any) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(m));
  }
  /** Open the socket (once) and say hello. Resolves when the server has accepted the session. */
  connect() {
    if (this.ready && this.ws && this.ws.readyState <= WebSocket.OPEN)
      return this.ready;
    const token = sessionToken();
    if (!token) return Promise.reject(new Error("Sign in to play online."));
    this.status = this.status === "idle" ? "connecting" : this.status;
    this.notify();
    const ws = new WebSocket(socketUrl());
    this.ws = ws;
    this.ready = new Promise<void>((resolve, reject) => {
      // Render's free plan can take half a minute to wake; say so instead of hanging.
      const timer = setTimeout(() => {
        reject(new Error("The match server is waking up. Try again."));
        ws.close();
      }, 40000);
      ws.onopen = () =>
        ws.send(
          JSON.stringify({
            t: "hello",
            token,
            rules: RULES_KNOWN,
            // This app shows what a table costs and pays, so the server may charge for it.
            stakes: true,
          }),
        );
      ws.onmessage = (e) => {
        const m = JSON.parse(String(e.data));
        if (m.t === "welcome") {
          clearTimeout(timer);
          this.retry = 0;
          this.netDown = this.noInternet = this.netSlow = false;
          this.pingAt = this.rtt = 0;
          resolve();
          // Back from a dropped connection: the server resends a live table right after its
          // welcome. Silence means the match ended (or the server restarted) while this phone
          // was away, and the table would otherwise stay frozen for good.
          if (this.status === "playing") {
            const tables = this.tables;
            setTimeout(() => {
              if (
                this.ws !== ws ||
                this.status !== "playing" ||
                this.tables !== tables
              )
                return;
              this.receive({
                t: "end",
                winner: null,
                reason: "gone",
                trophies: 0,
                xp: 0,
                pot: 0,
                refunded: 0,
                crate: null,
                player: null,
              });
            }, 4000);
          }
        }
        this.receive(m);
      };
      ws.onerror = () => {
        clearTimeout(timer);
        reject(new Error("Can't reach the match server."));
      };
      ws.onclose = () => {
        clearTimeout(timer);
        this.lost(ws);
      };
    });
    return this.ready;
  }
  /** The socket closed, or went silent past DEAD_MS. */
  private lost(ws: WebSocket) {
    if (this.ws !== ws) return;
    this.ws = null;
    this.ready = null;
    this.pingAt = 0;
    // A match survives a dropped connection: come back to the same seat.
    if (this.status === "playing") {
      this.netDown = true;
      void this.probe();
      const wait = Math.min(8000, 1000 * 2 ** this.retry++);
      setTimeout(() => {
        if (this.status === "playing") void this.connect().catch(() => {});
      }, wait);
    } else if (this.status === "queued" || this.status === "room") {
      this.status = "offline";
      this.error = "Connection lost. Search again.";
    }
    this.notify();
  }
  /** While reconnecting: can the phone reach the internet at all, or only not the game? */
  private async probe() {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 4000);
    try {
      await fetch(PROBE, {
        signal: ctl.signal,
        mode: "no-cors",
        cache: "no-store",
      });
      this.noInternet = false;
    } catch {
      this.noInternet = this.netDown;
    } finally {
      clearTimeout(t);
    }
    this.notify();
  }
  /** One ping at a time: a late reply already means slow, a missing one a dead socket. */
  private pingTick = () => {
    const ws = this.ws,
      now = Date.now();
    // A paused app (in the background, a call) skipped ticks: start over, the link may be fine.
    if (now - this.lastTick > PING_MS * 2) this.pingAt = 0;
    this.lastTick = now;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    if (!this.pingAt) {
      this.pingAt = now;
      this.send({ t: "ping", rtt: this.rtt });
      return;
    }
    const late = now - this.pingAt;
    if (late > DEAD_MS) {
      ws.onmessage = null;
      this.lost(ws);
      ws.close();
    } else if (late > SLOW_MS && !this.netSlow) {
      this.netSlow = true;
      this.notify();
    }
  };
  async queue(venueId: string) {
    this.reset();
    this.venueId = venueId;
    await this.connect();
    this.send({ t: "queue", venueId });
  }
  async createRoom(venueId: string) {
    this.reset();
    this.venueId = venueId;
    await this.connect();
    this.send({ t: "room", venueId });
  }
  async join(code: string) {
    this.reset();
    await this.connect();
    this.send({ t: "join", code: code.trim().toUpperCase() });
  }
  cancel() {
    this.send({ t: "cancel" });
    this.status = "idle";
    this.roomCode = "";
    this.notify();
  }
  resign() {
    this.send({ t: "resign" });
  }
  rematch() {
    this.rematchAsked = true;
    this.send({ t: "rematch" });
    this.notify();
  }
  emote(id: number) {
    this.send({ t: "emote", id });
    this.bubble = { mine: true, text: this.emotes[id] || "", at: Date.now() };
    this.notify();
  }
  /** Leave the table after a result (or abandon it from the menu, which resigns first). */
  leave() {
    if (this.status === "playing") this.resign();
    this.send({ t: "leave" });
    remember(null);
    this.stopTable();
    this.reset();
  }
  private reset() {
    this.status = "idle";
    this.error = "";
    this.roomCode = "";
    this.match = null;
    this.result = null;
    this.opponentAwayUntil = 0;
    this.opponentLeft = false;
    this.netDown = this.netSlow = this.noInternet = this.opponentSlow = false;
    this.rematchOffered = false;
    this.rematchAsked = false;
    this.bubble = null;
    this.notify();
  }
  private stopTable() {
    this.stopTimersOnly();
    session.endOnline();
  }
  /**
   * After the app was closed mid-match (a crash, a call, the system reclaiming memory), sign back
   * in so the server hands the table back; it holds the seat for 45 s. Without this the player
   * landed in the club and lost the match ("did not come back").
   */
  async resumeIfAny() {
    if (this.status !== "idle" || !sessionToken()) return;
    const raw = await AsyncStorage.getItem(LIVE_KEY).catch(() => null);
    if (!raw) return;
    let at = 0;
    try {
      at = JSON.parse(raw).at || 0;
    } catch {}
    if (Date.now() - at > 3 * 60 * 60 * 1000) return remember(null);
    try {
      await this.connect();
    } catch {
      return;
    }
    // The server sends the table right after its welcome when the seat is still ours.
    await new Promise((r) => setTimeout(r, 2500));
    // Read again after the wait: the match message changes it.
    const status = this.status as Status;
    if (status === "playing") return;
    remember(null);
    if (status !== "connecting") return;
    const ws = this.ws;
    this.ws = null;
    this.ready = null;
    this.status = "idle";
    ws?.close();
    this.notify();
  }
  /** Seat the local player at the table. This device is always player 0 on screen. */
  private startTable(m: any, resume: boolean) {
    const mirror = m.seat === 1;
    remember(m.id);
    this.match = {
      id: m.id,
      seat: m.seat,
      venue: m.venue,
      private: m.private,
      opponent: m.opponent,
      cues: m.cues,
      introUntil: Date.now() + (m.introMs || 0),
      entry: m.entry || 0,
      pot: m.pot || 0,
      coins: m.coins,
    };
    this.result = null;
    this.rematchAsked = this.rematchOffered = false;
    this.opponentAwayUntil = 0;
    this.opponentSlow = false;
    this.status = "playing";
    session.endOnline();
    session.cpu = null;
    session.matchRules = true;
    session.cueIds = [m.cues[m.seat], m.cues[1 - m.seat]];
    session.skin = m.venue.skin;
    // The server picks the rules both phones know; a server from before tiers sends none.
    session.rules = m.rules || 0;
    session.reset("break");
    session.remote = { ...m.opponent, seat: 1 - m.seat };
    if (resume && m.state) {
      session.localSeq = m.seq;
      session.loadTableState(m.state as TableState, mirror);
    } else {
      // Seat 0 breaks.
      session.progress.turn = m.seat === 0 ? 0 : 1;
      session.localSeq = 0;
    }
    // The first clock starts after the VS card, as the server's does.
    session.resetTurnClock();
    session.turnDeadline = Date.now() + (m.introMs || 0) + (m.turnMs || 0);
    session.onAction = (a: Action) => {
      if (a.t !== "timeout") this.send({ t: "act", action: a });
    };
    session.notify();
    if (this.netTimer) clearInterval(this.netTimer);
    this.netTimer = setInterval(this.pingTick, PING_MS);
    if (this.aimTimer) clearInterval(this.aimTimer);
    // Ten aim updates a second is enough for the opponent's cue to glide.
    this.aimTimer = setInterval(() => {
      if (
        session.cpuTurn ||
        session.running ||
        session.placement ||
        this.status !== "playing"
      )
        return;
      const aim = [session.angle, session.power, session.side, session.top]
        .map((n) => n.toFixed(4))
        .join();
      if (aim === this.lastAim) return;
      this.lastAim = aim;
      this.send({
        t: "aim",
        angle: session.angle,
        power: session.power,
        side: session.side,
        top: session.top,
      });
    }, 100);
  }
  private receive(m: any) {
    if (m.t === "pong") {
      this.online = m.online;
      if (!this.pingAt) return;
      this.rtt = Date.now() - this.pingAt;
      this.pingAt = 0;
      if (this.netSlow !== this.rtt > SLOW_MS) {
        this.netSlow = !this.netSlow;
        this.notify();
      }
      return;
    }
    if (__DEV__ && m.t !== "aim" && m.t !== "pong")
      console.info(
        "CueMaster live",
        (globalThis as any).__cmTag ?? "",
        m.t,
        m.seq ?? "",
        m.reason ?? m.status ?? m.message ?? "",
        this.status,
      );
    switch (m.t) {
      case "welcome":
        this.online = m.online;
        if (m.emotes) {
          this.emotes = [...m.emotes, ...(m.emojis || [])];
          this.emojiFrom = m.emotes.length;
        }
        break;
      case "queued":
        this.status = "queued";
        this.online = m.online;
        break;
      case "room":
        this.status = "room";
        this.roomCode = m.code;
        this.venueId = m.venueId;
        break;
      case "cancelled":
        break;
      case "match":
        this.tables++;
        this.startTable(m, m.state !== undefined);
        break;
      case "act": {
        const mine = this.match && m.seat === this.match.seat && !m.auto;
        if (mine) session.confirmed.set(m.seq, m.state);
        else
          session.inbox.push({ seq: m.seq, action: m.action, state: m.state });
        break;
      }
      case "reject":
        // The server did not accept what this phone just played: adopt its table.
        session.inbox = session.inbox.filter((x) => x.seq > m.seq);
        session.confirmed.clear();
        session.localSeq = m.seq;
        devAdopt(
          session,
          m.state,
          this.match?.seat === 1,
          "reject: " + m.message,
        );
        session.loadTableState(m.state, this.match?.seat === 1);
        session.resetTurnClock();
        break;
      case "aim":
        session.remoteAim = {
          angle: m.angle,
          power: m.power,
          side: m.side,
          top: m.top,
        };
        break;
      case "emote":
        if (this.emotes[m.id])
          this.bubble = {
            mine: false,
            text: this.emotes[m.id],
            at: Date.now(),
          };
        break;
      case "opponent":
        this.opponentAwayUntil =
          m.status === "away" ? Date.now() + m.returnMs : 0;
        this.opponentSlow = false;
        break;
      case "net":
        this.opponentSlow = m.opponent === "slow";
        break;
      case "end":
        remember(null);
        this.status = "ended";
        this.stopTimersOnly();
        this.result = {
          won: m.winner !== null && m.winner === this.match?.seat,
          draw: m.winner === null,
          reason: m.reason,
          trophies: m.trophies,
          xp: m.xp,
          pot: m.pot || 0,
          refunded: m.refunded || 0,
          crate: m.crate || null,
          player: m.player,
          revealAt: Date.now() + (m.revealMs || 0),
        };
        this.opponentAwayUntil = 0;
        break;
      case "rematch":
        this.rematchOffered = true;
        break;
      case "left":
        this.opponentLeft = true;
        break;
      case "error":
        this.error = m.message;
        if (this.status === "connecting") this.status = "idle";
        break;
    }
    this.notify();
  }
  private stopTimersOnly() {
    if (this.aimTimer) clearInterval(this.aimTimer);
    if (this.netTimer) clearInterval(this.netTimer);
    this.aimTimer = this.netTimer = null;
  }
}
export const online = new Online();
