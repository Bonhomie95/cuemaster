import React, { useEffect, useRef, useState } from "react";
import {
  Animated,
  Easing,
  Image,
  ImageSourcePropType,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { Avatar } from "./avatar";
import { Confetti } from "./MatchOverlays";
import { Enter, Press, Ring } from "./motion";
import { celebrate } from "./feedback";
import { sfx } from "./sound";

/** One end of the journey: a city with its art, or a level with just its number. */
type Stop = { label: string; art?: ImageSourcePropType };
export type AdvanceView = {
  from: Stop;
  to: Stop;
  title: string;
  note?: string;
};
const LINE = 260,
  STOP = 92,
  RIDER = 52,
  RIDE_MS = 1500;

/**
 * Moving up: the player's own picture rides from the level (or city) they were at to the next
 * one, its ring filling on the way, and the new one lights up as it arrives.
 */
export default function Advance({
  view,
  avatar,
  onDone,
}: {
  view: AdvanceView;
  avatar: number;
  onDone: () => void;
}) {
  const ride = useRef(new Animated.Value(0)).current;
  const land = useRef(new Animated.Value(0)).current;
  const [landed, setLanded] = useState(false);
  useEffect(() => {
    const whoosh = setTimeout(() => sfx("whoosh", 0.6), 450);
    const animation = Animated.timing(ride, {
      toValue: 1,
      duration: RIDE_MS,
      delay: 450,
      easing: Easing.inOut(Easing.cubic),
      useNativeDriver: true,
    });
    const arrive = Animated.timing(land, {
      toValue: 1,
      duration: 620,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    });
    animation.start(({ finished }) => {
      if (!finished) return;
      setLanded(true);
      celebrate("levelup");
      arrive.start();
    });
    return () => {
      clearTimeout(whoosh);
      animation.stop();
      arrive.stop();
    };
  }, []);
  const at = (outputRange: number[]) =>
    ride.interpolate({ inputRange: [0, 1], outputRange });
  return (
    <View style={s.root} accessibilityLiveRegion="polite">
      <Confetti play={landed} />
      <View
        style={s.row}
        accessible
        accessibilityLabel={`${view.from.label} to ${view.to.label}`}
      >
        <StopMark stop={view.from} />
        <View style={s.line}>
          <Animated.View
            style={[
              s.lineFill,
              { transform: [{ translateX: at([-LINE, 0]) }] },
            ]}
          />
        </View>
        <View>
          {/* A burst of light behind the new stop as the player arrives. */}
          <Animated.View
            pointerEvents="none"
            style={[
              s.burst,
              {
                opacity: land.interpolate({
                  inputRange: [0, 0.15, 1],
                  outputRange: [0, 0.8, 0],
                }),
                transform: [
                  {
                    scale: land.interpolate({
                      inputRange: [0, 1],
                      outputRange: [0.7, 2.3],
                    }),
                  },
                ],
              },
            ]}
          />
          <Animated.View
            style={{
              opacity: land.interpolate({
                inputRange: [0, 0.2],
                outputRange: [0.4, 1],
                extrapolate: "clamp",
              }),
              transform: [
                {
                  scale: land.interpolate({
                    inputRange: [0, 0.35, 1],
                    outputRange: [0.86, 1.28, 1.1],
                  }),
                },
              ],
            }}
          >
            <StopMark stop={view.to} lit={landed} />
          </Animated.View>
        </View>
        <Animated.View
          style={[
            s.rider,
            {
              opacity: land.interpolate({
                inputRange: [0, 0.3],
                outputRange: [1, 0],
                extrapolate: "clamp",
              }),
              transform: [
                { translateX: at([0, LINE + STOP]) },
                {
                  translateY: ride.interpolate({
                    inputRange: [0, 0.5, 1],
                    outputRange: [0, -26, 0],
                  }),
                },
              ],
            },
          ]}
        >
          <Ring
            angle={at([0, 360])}
            size={RIDER + 10}
            width={4}
            color="#ffd05b"
          >
            <Avatar id={avatar} size={RIDER} mine />
          </Ring>
        </Animated.View>
      </View>
      <View style={s.words}>
        {landed && (
          <>
            <Enter pop delay={180}>
              <Text style={s.title}>{view.title}</Text>
            </Enter>
            {!!view.note && (
              <Enter delay={320}>
                <Text style={s.note}>{view.note}</Text>
              </Enter>
            )}
            <Enter delay={520}>
              <Press
                accessibilityRole="button"
                accessibilityLabel="Keep playing"
                onPress={onDone}
                style={s.button}
              >
                <Text style={s.buttonText}>Keep playing</Text>
              </Press>
            </Enter>
          </>
        )}
      </View>
    </View>
  );
}
function StopMark({ stop, lit = false }: { stop: Stop; lit?: boolean }) {
  return (
    <View style={[s.stop, lit && s.lit]}>
      {stop.art ? (
        <Image source={stop.art} style={s.art} resizeMode="cover" />
      ) : (
        <Text style={s.number}>{stop.label}</Text>
      )}
      {!!stop.art && (
        <Text style={s.city} numberOfLines={1}>
          {stop.label}
        </Text>
      )}
    </View>
  );
}
const s = StyleSheet.create({
  root: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 34,
    backgroundColor: "#030b14f0",
  },
  row: { flexDirection: "row", alignItems: "center" },
  line: {
    width: LINE,
    height: 6,
    overflow: "hidden",
    backgroundColor: "#ffffff1f",
  },
  lineFill: { width: LINE, height: 6, backgroundColor: "#ffd05b" },
  stop: {
    width: STOP,
    height: STOP,
    borderRadius: STOP / 2,
    borderWidth: 3,
    borderColor: "#5d7b90",
    backgroundColor: "#0b2233",
    alignItems: "center",
    justifyContent: "center",
  },
  lit: { borderColor: "#ffd05b" },
  art: { width: STOP - 6, height: STOP - 6, borderRadius: STOP / 2 },
  number: { color: "#fffdf3", fontSize: 40, fontWeight: "900" },
  city: {
    position: "absolute",
    top: STOP + 2,
    width: 150,
    textAlign: "center",
    color: "#fffdf3",
    fontSize: 14,
    fontWeight: "800",
  },
  burst: {
    position: "absolute",
    width: STOP,
    height: STOP,
    borderRadius: STOP / 2,
    backgroundColor: "#ffe9b5",
  },
  rider: { position: "absolute", left: (STOP - RIDER - 10) / 2 },
  // Holds its height from the start, so nothing jumps when the words arrive.
  words: { height: 128, alignItems: "center", gap: 8 },
  title: { color: "#ffd05b", fontSize: 30, fontWeight: "900" },
  note: { color: "#bfd4e2", fontSize: 14, fontWeight: "600" },
  button: {
    minHeight: 44,
    paddingHorizontal: 28,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#24dbb3",
  },
  buttonText: { color: "#06231c", fontSize: 15, fontWeight: "900" },
});
