import React, { useEffect, useRef, useState } from "react";
import {
  Animated,
  Easing,
  Image,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { coinsShort } from "./ladder";
import { icons } from "./art";
import { CountUp } from "./motion";
import { sfx } from "./sound";

const COINS = 8,
  FLY_MS = 620,
  STAGGER_MS = 70;

/**
 * The player's coins at the top right while they change: an entry flies out of the purse onto
 * the table, winnings fly from the table into it, and the balance counts along.
 */
export default function CoinPurse({
  balance,
  change,
  delay,
  until,
}: {
  /** The balance once the change has gone through. */
  balance: number;
  /** Negative for an entry paid, positive for coins won or given back. */
  change: number;
  delay: number;
  /** When to fade away; it stays while mounted without it. */
  until?: number;
}) {
  const insets = useSafeAreaInsets();
  const win = useWindowDimensions();
  // Landscape-locked: the reported orientation can lag on device, so derive it from the sizes.
  const width = Math.max(win.width, win.height),
    height = Math.min(win.width, win.height);
  const top = 12 + insets.top,
    right = 16 + insets.right;
  const paying = change < 0;
  const [shown, setShown] = useState(balance - change);
  const coins = useRef(
    Array.from({ length: COINS }, (_, i) => ({
      fly: new Animated.Value(0),
      // Spread around the middle of the table, the same every time.
      x: Math.sin(i * 2.4) * 70,
      y: Math.cos(i * 2.4) * 34,
    })),
  ).current;
  const enter = useRef(new Animated.Value(0)).current;
  const label = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const timers: ReturnType<typeof setTimeout>[] = [];
    const run = [
      Animated.timing(enter, {
        toValue: 1,
        duration: 260,
        useNativeDriver: true,
      }),
      Animated.sequence([
        Animated.delay(delay),
        Animated.parallel([
          Animated.stagger(
            STAGGER_MS,
            coins.map((c) =>
              Animated.timing(c.fly, {
                toValue: 1,
                duration: FLY_MS,
                easing: Easing.inOut(Easing.quad),
                useNativeDriver: true,
              }),
            ),
          ),
          Animated.timing(label, {
            toValue: 1,
            duration: 1500,
            useNativeDriver: true,
          }),
        ]),
      ]),
    ];
    run.forEach((a) => a.start());
    // An entry leaves the balance at once; winnings count up as the first coin lands.
    timers.push(
      setTimeout(
        () => {
          sfx("coins", 0.7);
          setShown(balance);
        },
        delay + (paying ? 0 : FLY_MS - 60),
      ),
    );
    if (until)
      timers.push(
        setTimeout(
          () =>
            Animated.timing(enter, {
              toValue: 0,
              duration: 300,
              useNativeDriver: true,
            }).start(),
          Math.max(0, until - Date.now() - 300),
        ),
      );
    return () => {
      run.forEach((a) => a.stop());
      timers.forEach(clearTimeout);
    };
  }, []);
  return (
    <Animated.View
      pointerEvents="none"
      accessible
      accessibilityLabel={`${Math.abs(change).toLocaleString()} coins ${paying ? "paid" : "added"}. Balance ${balance.toLocaleString()}.`}
      style={[s.root, { top, right, opacity: enter }]}
    >
      <View style={s.pill}>
        <Image source={icons.coin} style={s.icon} />
        <CountUp
          value={shown}
          format={(n) => coinsShort(n, 1_000_000)}
          style={s.value}
        />
      </View>
      <Animated.Text
        style={[
          s.change,
          {
            color: paying ? "#ff9d8a" : "#7ff0d6",
            opacity: label.interpolate({
              inputRange: [0, 0.1, 0.75, 1],
              outputRange: [0, 1, 1, 0],
            }),
            transform: [
              {
                translateY: label.interpolate({
                  inputRange: [0, 1],
                  outputRange: paying ? [0, 12] : [12, 0],
                }),
              },
            ],
          },
        ]}
      >
        {paying ? "−" : "+"}
        {coinsShort(Math.abs(change))}
      </Animated.Text>
      {coins.map((c, i) => {
        // From the purse's own coin to the middle of the table, or back.
        const table = [
            -(width / 2 - right - 70) + c.x,
            height / 2 - top - 17 + c.y,
          ],
          path = (k: 0 | 1) =>
            c.fly.interpolate({
              inputRange: [0, 1],
              outputRange: paying ? [0, table[k]] : [table[k], 0],
            });
        return (
          <Animated.Image
            key={i}
            source={icons.coin}
            style={[
              s.coin,
              {
                opacity: c.fly.interpolate({
                  inputRange: [0, 0.08, 0.86, 1],
                  outputRange: [0, 1, 1, 0],
                }),
                transform: [
                  { translateX: path(0) },
                  { translateY: path(1) },
                  {
                    scale: c.fly.interpolate({
                      inputRange: [0, 0.5, 1],
                      outputRange: [0.8, 1.35, 0.8],
                    }),
                  },
                ],
              },
            ]}
          />
        );
      })}
    </Animated.View>
  );
}
const s = StyleSheet.create({
  root: { position: "absolute", zIndex: 60, alignItems: "flex-end" },
  pill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    height: 36,
    paddingLeft: 4,
    paddingRight: 14,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: "#ffd05b66",
    backgroundColor: "#04121df2",
  },
  icon: { width: 28, height: 28 },
  value: {
    color: "#ffe9a8",
    fontSize: 16,
    fontWeight: "900",
    minWidth: 40,
    textAlign: "right",
    fontVariant: ["tabular-nums"],
  },
  change: {
    marginTop: 4,
    marginRight: 12,
    fontSize: 18,
    fontWeight: "900",
  },
  coin: { position: "absolute", top: 4, left: 4, width: 28, height: 28 },
});
