import React, { useEffect, useRef } from "react";
import { Animated, Easing, Image, StyleSheet, Text, View } from "react-native";
import Feather from "@expo/vector-icons/Feather";
import { Player, coinsShort } from "./api";
import { icons } from "./art";
import { Avatar } from "./avatar";
import { Press, CountUp, Ring } from "./motion";

/** The player's picture inside the way to their next level, which fills clockwise as they win. */
export function LevelRing({
  player,
  size,
  style,
}: {
  player: Player;
  size: number;
  style?: React.ComponentProps<typeof Avatar>["style"];
}) {
  const target = ((player.xp % 100) / 100) * 360;
  const angle = useRef(new Animated.Value(target)).current;
  const level = useRef(player.level);
  useEffect(() => {
    // A new level starts its ring from empty rather than running backwards.
    if (level.current !== player.level) angle.setValue(0);
    level.current = player.level;
    const animation = Animated.timing(angle, {
      toValue: target,
      duration: 900,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    });
    animation.start();
    return () => animation.stop();
  }, [target, player.level]);
  const width = Math.max(3, Math.round(size / 13));
  return (
    <Ring
      angle={angle}
      size={size + width * 2 + 4}
      width={width}
      color="#24dbb3"
      track="#ffffff2e"
    >
      <Avatar id={player.avatar} size={size} mine style={style} />
    </Ring>
  );
}

/**
 * The club's header pieces: who you are and how far to the next level on the left, what you
 * hold on the right. Each balance carries its own "+" because the top bar is where every
 * player looks when they are short.
 */
export function PlayerBadge({
  player,
  selected,
  onPress,
  compact = false,
}: {
  player: Player;
  selected: boolean;
  onPress: () => void;
  compact?: boolean;
}) {
  return (
    <Press
      accessibilityRole="button"
      accessibilityLabel={`Open profile. Level ${player.level}, ${player.xp % 100}% of the way to the next.`}
      accessibilityState={{ selected }}
      onPress={onPress}
      style={s.badge}
    >
      <View>
        <LevelRing
          player={player}
          size={38}
          style={[s.avatar, selected && { borderColor: "#ffd05b" }]}
        />
        <View style={s.level}>
          <Text style={s.levelText}>{player.level}</Text>
        </View>
      </View>
      {!compact && (
        <Text style={s.name} numberOfLines={1}>
          {player.name}
        </Text>
      )}
    </Press>
  );
}

export function CurrencyPill({
  kind,
  value,
  onPlus,
}: {
  kind: "coins" | "rubies";
  value: number;
  onPlus: () => void;
}) {
  const coins = kind === "coins";
  return (
    <Press
      accessibilityRole="button"
      accessibilityLabel={`${value.toLocaleString()} ${kind}. Open the shop.`}
      onPress={onPlus}
      scale={0.95}
      style={s.pill}
    >
      <Image source={coins ? icons.coin : icons.ruby} style={s.icon} />
      <CountUp
        value={value}
        format={(n) => coinsShort(n, 1_000_000)}
        style={[s.value, { color: coins ? "#ffe9a8" : "#ffd7db" }]}
      />
      <View style={s.plus}>
        <Feather name="plus" size={12} color="#06231c" />
      </View>
    </Press>
  );
}

const s = StyleSheet.create({
  badge: { flexDirection: "row", alignItems: "center", gap: 9 },
  avatar: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 2,
    borderColor: "transparent",
    backgroundColor: "#254338",
  },
  level: {
    position: "absolute",
    right: -5,
    bottom: -4,
    minWidth: 20,
    height: 20,
    paddingHorizontal: 4,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#ffd05b",
    borderWidth: 2,
    borderColor: "#081512",
  },
  levelText: { color: "#10233a", fontSize: 10, fontWeight: "900" },
  name: { color: "#fffdf3", fontSize: 13, fontWeight: "800", maxWidth: 110 },
  pill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    height: 34,
    paddingLeft: 4,
    paddingRight: 4,
    borderRadius: 17,
    borderWidth: 1,
    borderColor: "#ffffff22",
    backgroundColor: "#04121dd9",
  },
  icon: { width: 28, height: 28 },
  value: {
    fontSize: 14,
    fontWeight: "900",
    minWidth: 34,
    fontVariant: ["tabular-nums"],
  },
  plus: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#24dbb3",
  },
});
