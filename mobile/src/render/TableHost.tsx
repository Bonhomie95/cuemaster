import React, {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { Platform, StyleSheet, View, useWindowDimensions } from "react-native";
import {
  useSafeAreaInsets,
  type EdgeInsets,
} from "react-native-safe-area-context";
import { session } from "../game/session";
import { Canvas } from "./Canvas";
import { Scene } from "./Scene";
import { warmTextures } from "./textures";

/**
 * The one 3D table the app keeps alive. It mounts under the club at start-up, so shaders,
 * geometry and textures are already on the GPU by the time a match opens: the table screen
 * shows a scene that is already drawn instead of "Preparing your table…". While no game is
 * active the frame loop stops, so it costs nothing to keep.
 */
type HostState = {
  ready: boolean;
  active: boolean;
  error: string;
  compatibility: boolean;
  attempt: number;
  listeners: Set<() => void>;
};
// Kept on the global so a Fast Refresh of this module cannot orphan the mounted canvas from
// the state the table screen writes to (that showed as an empty stage in development).
const state: HostState = ((globalThis as any).__cmTableHost ??= {
  ready: false,
  active: false,
  error: "",
  compatibility: false,
  attempt: 0,
  listeners: new Set<() => void>(),
});
// Development only: EXPO_PUBLIC_CM_COMPAT_OS=ios (or android) starts that platform on the 2D
// table. The iOS simulator draws OpenGL ES in software at well under a frame a second, and the
// physics only advances inside frames, so simulator matches need the 2D table to run in real time.
if (__DEV__ && process.env.EXPO_PUBLIC_CM_COMPAT_OS === Platform.OS)
  state.compatibility = true;
const notify = () => state.listeners.forEach((l) => l());
export const tableHost = {
  subscribe(l: () => void) {
    state.listeners.add(l);
    return () => void state.listeners.delete(l);
  },
  snapshot: () =>
    `${state.ready}|${state.active}|${state.error}|${state.compatibility}|${state.attempt}`,
  setActive(active: boolean) {
    if (state.active === active) return;
    state.active = active;
    notify();
  },
  retry() {
    state.compatibility = false;
    state.error = "";
    state.ready = false;
    state.attempt++;
    notify();
  },
  useCompatibility() {
    state.error = "";
    state.compatibility = true;
    notify();
  },
};
export function useTableHost() {
  useSyncExternalStore(tableHost.subscribe, tableHost.snapshot);
  return state;
}
/** Web previews keep a 16:9 stage; devices use the whole screen. */
export const stageHeight = (width: number, height: number) =>
  Platform.OS === "web" ? Math.min(height, width * 0.5625) : height;

/**
 * How far the table keeps from each edge of the screen: the player cards (`bar` is their height)
 * and a clear band above it, the power, spin and aim controls at its sides.
 */
export const tableHud = (insets: EdgeInsets, bar = 54) => ({
  top: 8 + insets.top + bar + 22,
  bottom: 6 + insets.bottom + 34,
  left: 26 + insets.left + 48,
  right: 22 + insets.right + 58,
});

class SceneBoundary extends React.Component<
  { children: React.ReactNode; onError: (message: string) => void },
  { error: string | null }
> {
  state = { error: null as string | null };
  static getDerivedStateFromError(e: Error) {
    return { error: e.message };
  }
  componentDidCatch(e: Error) {
    console.error("CueMaster table failed", e);
    this.props.onError(
      "The graphics could not start. Try loading the table again.",
    );
  }
  render() {
    if (this.state.error) return null;
    return this.props.children;
  }
}

export function TableHost() {
  const host = useTableHost();
  const win = useWindowDimensions();
  const width = Math.max(win.width, win.height),
    height = Math.min(win.width, win.height);
  const insets = useSafeAreaInsets();
  // The scene is drawn before any match opens; without this its first picture has the table
  // sitting under the player cards.
  if (!host.ready && !host.active) session.hud = tableHud(insets);
  const mountedAt = useRef(Date.now());
  // Bake the textures in small background steps first; mounting the scene before that would
  // generate them in one blocking go on the JS thread and freeze the welcome screen.
  const [warm, setWarm] = useState(false);
  useEffect(() => {
    let active = true;
    void warmTextures().then(
      () => {
        if (active) setWarm(true);
      },
      () => {
        if (active) tableHost.useCompatibility();
      },
    );
    return () => {
      active = false;
    };
  }, [host.attempt]);
  useEffect(() => {
    if (host.ready || host.error || host.compatibility) return;
    // A context that never draws falls back to the 2D table. The budget is generous because it
    // runs from app start, not from the moment a player taps Play.
    const timer = setTimeout(
      () => {
        if (!state.ready) tableHost.useCompatibility();
      },
      host.active ? 7000 : 30000,
    );
    return () => clearTimeout(timer);
  }, [host.active, host.ready, host.error, host.compatibility, host.attempt]);
  if (!warm || host.compatibility || host.error) return null;
  return (
    // Never flattened: with opacity 1 and pointer events "auto" the new architecture would drop
    // this View from the native tree and re-parent the GL view under it, and expo-gl on iOS
    // destroys its context the moment its view leaves its parent (expo/expo#37725). That showed
    // as a table frozen on its first frame while the match played on underneath it.
    <View
      collapsable={false}
      pointerEvents={host.active ? "auto" : "none"}
      style={[
        s.host,
        {
          height: stageHeight(width, height),
          opacity: host.active ? 1 : 0,
        },
      ]}
    >
      <SceneBoundary
        key={host.attempt}
        onError={() => {
          tableHost.useCompatibility();
        }}
      >
        <Canvas
          frameloop={host.active || !host.ready ? "always" : "never"}
          camera={{ position: [0, 3, 0.001], fov: 19, near: 0.05, far: 40 }}
          dpr={[1, 1.7]}
          gl={{
            antialias: Platform.OS === "web",
            alpha: true,
            powerPreference: "high-performance",
          }}
        >
          <Scene
            active={host.active}
            onReady={() => {
              state.ready = true;
              notify();
              if (__DEV__)
                console.log(
                  `CueMaster 3D table ready ${Date.now() - mountedAt.current} ms after app start`,
                );
            }}
          />
        </Canvas>
      </SceneBoundary>
    </View>
  );
}
const s = StyleSheet.create({
  host: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    maxWidth: 1700,
    alignSelf: "center",
  },
});
