// Frame-stepped capture of a computer match for the store video, on the Android emulator.
// The app's clock (performance.now, Date.now, timers, Animated) runs on a virtual clock that only
// moves when this script steps it, 1/30 s per frame; after each step it waits for the app to draw
// and grabs the emulator's screen. autopilot.js plays the player's seat with the computer's planner.
//
//   1. Emulator CueMaster_Test (2856x1280 landscape) running a debug build of the app, loading a
//      development bundle: `npx expo start --port 8082` in mobile/, `adb reverse tcp:8082 tcp:8082`
//      and tcp:4000 for the local API (a scratch database lets you open any city for the player).
//   2. Open Vs Computer so the venue cards show, and only then start this script. If a "Rack still
//      open" box comes up, quit it, force-stop and reopen the app and open Vs Computer again: this
//      script makes every animation JS-driven, and a button that already ran a native animation in
//      the same app run throws a red screen when it animates again.
//   3. PLAY_AT=x,y node tools/store-video/record.mjs <outDir>   (x,y: the venue's "Play a rival")
//   4. python3 tools/store-video/assemble.py <outDir> <videoDir> a-b c-d ...   (frame ranges)
// About 1.3 s a frame, so a whole match takes 30-45 minutes. <outDir>/log.jsonl has the table
// state every 10 frames for picking the ranges.
import { createRequire } from "node:module";
import { spawnSync } from "node:child_process";
import {
  readFileSync,
  appendFileSync,
  mkdirSync,
  readdirSync,
  renameSync,
  rmSync,
} from "node:fs";
import { fileURLToPath } from "node:url";

const WebSocket = createRequire(
  new URL("../../server/package.json", import.meta.url),
)("ws");
const HERE = fileURLToPath(new URL(".", import.meta.url));
const OUT = process.argv[2];
if (!OUT) throw Error("usage: PLAY_AT=x,y node record.mjs <outDir>");
const MAX = Number(process.env.MAX || 6000); // a full match ran 4,200 frames (9 Dec)
const TAIL = Number(process.env.TAIL || 150); // frames kept after the match ends
const STEP = 1000 / 30;
const [tapX, tapY] = (process.env.PLAY_AT || "").split(",").map(Number);
const port = Number(process.env.METRO_PORT || 8082);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const adb = (...a) =>
  spawnSync("adb", ["-s", process.env.ADB_SERIAL || "emulator-5554", ...a], {
    encoding: "utf8",
  });
const tmp = `${OUT}/.tmp`;
mkdirSync(tmp, { recursive: true });

const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
const target =
  list.find((t) =>
    /hermes|react/i.test(t.title + t.description + (t.vm || "")),
  ) || list[0];
const ws = new WebSocket(
  target.webSocketDebuggerUrl
    .replace("localhost", "127.0.0.1")
    .replace("[::1]", "127.0.0.1"),
  {
    headers: { Origin: `http://127.0.0.1:${port}` },
  },
);
await new Promise((r, j) => (ws.once("open", r), ws.once("error", j)));
let id = 0;
const ev = (expression) =>
  new Promise((resolve) => {
    const my = ++id;
    const on = (raw) => {
      const m = JSON.parse(raw);
      if (m.id !== my) return;
      ws.off("message", on);
      if (m.result?.exceptionDetails)
        console.log(
          "EXC",
          JSON.stringify(m.result.exceptionDetails).slice(0, 300),
        );
      resolve(m.result?.result?.value);
    };
    ws.on("message", on);
    ws.send(
      JSON.stringify({
        id: my,
        method: "Runtime.evaluate",
        params: { expression, returnByValue: true },
      }),
    );
  });
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

// 0. In a development bundle the game's planner and React Native's Animated come from Metro's
// module table, so nothing in the source has to change for a recording.
log(
  "modules",
  await ev(`(() => {
  const r = globalThis.__r, mods = r && r.getModules && r.getModules();
  if (!mods) return "no module table";
  const list = mods instanceof Map ? [...mods.entries()] : Object.entries(mods);
  const find = (end) => { const hit = list.find(([, m]) => m && m.verboseName && m.verboseName.endsWith(end)); return hit ? r(Number(hit[0])) : null; };
  const cpu = find("src/game/cpu.ts"), rn = find("node_modules/react-native/index.js");
  if (cpu) globalThis.__cmPlan = { planCpuShot: cpu.planCpuShot, cpuPlacement: cpu.cpuPlacement };
  if (rn) { globalThis.__Animated = rn.Animated; rn.LogBox && rn.LogBox.ignoreAllLogs(true); }
  return JSON.stringify({ cm: !!globalThis.__cm, plan: !!(cpu && cpu.planCpuShot), animated: !!(rn && rn.Animated) });
})()`),
);

// 1. Virtual clock (warp.js), a step helper, virtual timers and JS-driven Animated.
log("warp", await ev(readFileSync(`${HERE}/warp.js`, "utf8")));
log(
  "setup",
  await ev(`(() => {
  const w = globalThis.__warp;
  w.step = (ms) => { w.baseVirt += ms; w.baseReal = w.realPerf(); return w.baseVirt; };
  if (!globalThis.__vt) {
    const realST = globalThis.setTimeout, realCT = globalThis.clearTimeout, realSI = globalThis.setInterval, realCI = globalThis.clearInterval;
    const timers = new Map();
    let seq = 900000000;
    const vt = (globalThis.__vt = { realST, realCT, realSI, realCI, timers });
    globalThis.setTimeout = (fn, ms, ...args) => { const k = ++seq; timers.set(k, { fn, args, due: w.virt() + (+ms || 0), every: 0 }); return k; };
    globalThis.setInterval = (fn, ms, ...args) => { const every = Math.max(1, +ms || 0), k = ++seq; timers.set(k, { fn, args, due: w.virt() + every, every }); return k; };
    globalThis.clearTimeout = globalThis.clearInterval = (k) => { if (timers.has(k)) timers.delete(k); else { realCT(k); realCI(k); } };
    vt.pump = realSI(() => {
      const now = w.virt();
      for (const [k, t] of [...timers]) {
        if (!timers.has(k) || t.due > now) continue;
        if (t.every) t.due += t.every * (Math.floor((now - t.due) / t.every) + 1); else timers.delete(k);
        try { if (typeof t.fn === "function") t.fn(...t.args); } catch (e) { globalThis.__vtErr = String(e); }
      }
    }, 4);
  }
  const A = globalThis.__Animated;
  if (A && !A.__virtual) {
    const timing = A.timing, spring = A.spring, sequence = A.sequence;
    const js = (c) => ({ ...(c || {}), useNativeDriver: false, delay: 0 });
    A.delay = (ms) => timing(new A.Value(0), { toValue: 1, duration: ms, useNativeDriver: false });
    A.timing = (v, c) => (c && c.delay ? sequence([A.delay(c.delay), timing(v, js(c))]) : timing(v, js(c)));
    A.spring = (v, c) => (c && c.delay ? sequence([A.delay(c.delay), spring(v, js(c))]) : spring(v, js(c)));
    A.__virtual = true;
  }
  // The match object is created when the app loads, before the warp, so its shot clock kept the
  // real Date.now: point it at the warped one or every turn times out in a few frames.
  if (globalThis.__cm) globalThis.__cm.now = () => Date.now();
  w.set(1, true);
  return JSON.stringify({ animated: !!(A && A.__virtual), timers: !!globalThis.__vt, clock: globalThis.__cm && globalThis.__cm.now() });
})()`),
);

// 2. The scripted player (autopilot.js) with a quicker eye than a person's, on the virtual clock.
await ev(
  "globalThis.__autoBeat = 0.45; globalThis.__autoAim = 1.7; globalThis.__autoPause = false; 1",
);
log("autopilot", await ev(readFileSync(`${HERE}/autopilot.js`, "utf8")));

const STATE = `JSON.stringify((() => { const s = globalThis.__cm, p = s.progress; return {
  cpu: !!s.cpu, fin: p.finished, run: s.running, cpuTurn: s.cpuTurn, place: !!s.placement, sh: s.shots, turn: p.turn,
  foul: p.foul, groups: p.groups, down: s.world.balls.filter(b => b.pocketed && b.id).map(b => b.id), err: globalThis.__autoErr || globalThis.__vtErr || null }; })())`;
const FRAME = `(() => { globalThis.__fr = 0; requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => { globalThis.__fr = 1; }))); return 1; })()`;
async function drawn() {
  await ev(FRAME);
  for (let i = 0; i < 400; i++) {
    if (await ev("globalThis.__fr")) return true;
    await sleep(10);
  }
  return false;
}
function grab(n) {
  for (const f of readdirSync(tmp)) rmSync(`${tmp}/${f}`);
  adb("emu", "screenrecord", "screenshot", tmp);
  const f = readdirSync(tmp).find((x) => x.endsWith(".png"));
  if (!f) return false;
  renameSync(`${tmp}/${f}`, `${OUT}/f${String(n).padStart(5, "0")}.png`);
  return true;
}

// 3. Start the match, then step and grab until the match has ended and TAIL frames have passed.
if (tapX) adb("shell", "input", "tap", String(tapX), String(tapY));
let endAt = Infinity,
  last = "";
const t0 = Date.now();
for (let n = 0; n < MAX && n < endAt; n++) {
  await ev(`__warp.step(${STEP}); 1`);
  const ok = await drawn();
  await sleep(25);
  if (!grab(n)) log("grab failed", n);
  if (n % 10 === 0) {
    const raw = await ev(STATE);
    const st = raw ? JSON.parse(raw) : null;
    appendFileSync(`${OUT}/log.jsonl`, JSON.stringify({ n, ok, ...st }) + "\n");
    if (st?.err && st.err !== last) log("ERR", (last = st.err).slice(0, 200));
    if (st?.fin && endAt === Infinity) {
      endAt = n + TAIL;
      log("finished at frame", n);
    }
    if (n % 300 === 0)
      log(
        `frame ${n}, ${((Date.now() - t0) / (n + 1) / 1000).toFixed(2)} s/frame`,
        raw?.slice(0, 160),
      );
  }
}
await ev("__warp.set(1, false); globalThis.__autoPause = true; 1");
log("done");
ws.close();
