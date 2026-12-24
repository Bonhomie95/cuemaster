import React, { createContext, useContext, useMemo, useState } from "react";
import { Dimensions, Platform, View } from "react-native";
import {
  SafeAreaInsetsContext,
  SafeAreaProvider,
  useSafeAreaInsets,
} from "react-native-safe-area-context";
import { landscapeBox, type Box } from "./landscapeBox";

const StageSize = createContext<Box>({ width: 0, height: 0 });
/** The landscape area the game is laid out in: the whole screen, or a band of an upright window. */
export const useStage = () => useContext(StageSize);

/** An iPad window's close and resize buttons sit in the top corner without counting as an inset. */
function Insets({
  full,
  children,
}: React.PropsWithChildren<{ full: boolean }>) {
  const insets = useSafeAreaInsets();
  const top =
    full && Platform.OS === "ios" && Platform.isPad
      ? Math.max(insets.top, 32)
      : insets.top;
  const value = useMemo(() => ({ ...insets, top }), [insets, top]);
  return (
    <SafeAreaInsetsContext.Provider value={value}>
      {children}
    </SafeAreaInsetsContext.Provider>
  );
}

/**
 * The game is landscape on every screen. Built with the iOS 27 SDK it can still be given an
 * upright window on an iPad, where it plays as a landscape band across the middle.
 */
export function Stage({ children }: { children: React.ReactNode }) {
  // Measured, not asked for: the reported window size can lag behind a rotation on device.
  const [size, setSize] = useState<Box>(() => {
    const { width, height } = Dimensions.get("window");
    return { width: Math.max(width, height), height: Math.min(width, height) };
  });
  const { width, height, scale } = landscapeBox(size);
  return (
    <View
      style={{
        flex: 1,
        alignItems: "center",
        justifyContent: "center",
        overflow: "hidden",
        backgroundColor: "#080c15",
      }}
      onLayout={(e) => {
        const { width, height } = e.nativeEvent.layout;
        if (width > 0 && height > 0)
          setSize((s) =>
            s.width === width && s.height === height ? s : { width, height },
          );
      }}
    >
      {/* Never flattened: the 3D table's view must not change parent (see TableHost). */}
      <View
        collapsable={false}
        style={[{ width, height }, scale !== 1 && { transform: [{ scale }] }]}
      >
        <StageSize.Provider value={{ width, height }}>
          {/* In here, so a band only gets the insets it really touches. */}
          <SafeAreaProvider>
            <Insets full={height === size.height}>{children}</Insets>
          </SafeAreaProvider>
        </StageSize.Provider>
      </View>
    </View>
  );
}
