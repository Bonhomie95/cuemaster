import { LinearGradient } from "expo-linear-gradient";
import { grabAim, dragAim, type AimDrag } from "../game/stroke";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { PanResponder, StyleSheet, Text, View } from "react-native";
import { session, skins } from "../game/session";
import { H, W, R, LUCKY, pocketIndex } from "../physics/engine";
import { ballColors, luckyColors } from "./textures";
import { aimPreview } from "./aimGuide";
import {
  pockets,
  lip,
  DropClock,
  DROP_SECONDS,
  sinkPose,
  showPocket,
} from "./pockets";

/** A GL-independent view of the same world, for devices whose renderer cannot start. */
export default function CompatibilityTable() {
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [, paint] = useState(0);
  const drops = useMemo(() => new DropClock(), []);
  const grip = useRef<AimDrag | null>(null);
  const drag = useRef({ x: 0, y: 0, placing: false, calling: false });
  const scaleRef = useRef(1);
  useEffect(() => {
    let frame = 0;
    let previous: number | undefined;
    const update = (time: number) => {
      const dt = previous === undefined ? 0 : (time - previous) / 1000;
      session.update(dt);
      drops.step(
        session.world.balls,
        dt * (session.replaying ? 0.4 : 1),
        session.snapDrops,
      );
      session.snapDrops = false;
      previous = time;
      paint((n) => n + 1);
      frame = requestAnimationFrame(update);
    };
    frame = requestAnimationFrame(update);
    return () => cancelAnimationFrame(frame);
  }, []);
  const canAim = () =>
    !session.running &&
    !session.cpuTurn &&
    !session.progress.finished &&
    !session.progress.breakChoice;
  const interact = (x: number, y: number) => {
    if (!canAim()) return;
    const worldX = x / scaleRef.current - H;
    const worldZ = y / scaleRef.current - W;
    const cue = session.world.balls.find((b) => b.id === 0);
    if (!cue) return;
    if (session.placement) session.placeCue(worldX, worldZ, false);
    else
      session.aim(
        dragAim(
          grip.current,
          cue,
          { x: worldX, z: worldZ },
          session.angle,
          session.turnSerial,
        ),
      );
  };
  const responder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: canAim,
        onMoveShouldSetPanResponder: canAim,
        onPanResponderGrant: (event) => {
          const { locationX: x, locationY: y } = event.nativeEvent;
          // A touch on a pocket calls it, where the table's rules ask for calls.
          const wx = x / scaleRef.current - H,
            wz = y / scaleRef.current - W,
            pocket = pockets.find(
              (p) => Math.hypot(p.x - wx, p.z - wz) < p.r + 0.072,
            );
          if (
            pocket &&
            (session.callPocket(pocketIndex(pocket.x, pocket.z)) ||
              session.pocketCall?.kind === "last")
          ) {
            drag.current = { x, y, placing: false, calling: true };
            return;
          }
          const cue = session.world.balls.find((b) => b.id === 0);
          grip.current = cue
            ? grabAim(
                cue,
                { x: wx, z: wz },
                session.angle,
                session.turnSerial,
                session.directCue,
              )
            : null;
          if (
            cue &&
            !session.placement &&
            Math.hypot(
              x / scaleRef.current - H - cue.x,
              y / scaleRef.current - W - cue.z,
            ) <
              R * 2.5
          )
            session.pickUpCue();
          drag.current = { x, y, placing: session.placement, calling: false };
          interact(x, y);
        },
        onPanResponderMove: (_event, gesture) => {
          if (!drag.current.calling && gesture.numberActiveTouches === 1)
            interact(drag.current.x + gesture.dx, drag.current.y + gesture.dy);
        },
        onPanResponderRelease: () => {
          const cue = session.world.balls.find((b) => b.id === 0);
          if (
            drag.current.placing &&
            session.placement &&
            !session.cpuTurn &&
            cue
          )
            session.placeCue(cue.x, cue.z);
          drag.current.placing = false;
        },
        onPanResponderTerminate: () => {
          drag.current.placing = false;
        },
      }),
    [],
  );
  const hud = session.hud;
  // Same fit as the 3D camera (TABLE_X, TABLE_Z in Scene.tsx) inside the HUD rectangle.
  const safeWidth = Math.max(1, size.width - hud.left - hud.right);
  const safeHeight = Math.max(1, size.height - hud.top - hud.bottom);
  const scale = Math.min(safeWidth / (2 * 1.47), safeHeight / (2 * 0.764));
  scaleRef.current = scale;
  const width = 2 * H * scale,
    height = 2 * W * scale;
  const left = hud.left + (safeWidth - width) / 2;
  const top = hud.top + (safeHeight - height) / 2;
  const skin = skins[session.skin];
  const diameter = 2 * R * scale;
  const cue = session.world.balls.find((b) => b.id === 0);
  const guide = cue && aimPreview(session);
  const forbidden = guide?.warning ? guide.hit : null;
  const warningRadius = diameter * 0.69;
  // Ball in hand after a foul: a ring pulses round the cue ball (or where it waits in hand).
  const ring = session.showsInHand
    ? cue?.pocketed
      ? session.inHandSpot()
      : cue
    : null;
  const slide = session.glidePoint();
  const ghost = session.ghost?.world.balls.find((b) => b.id === 0);
  const call = session.pocketCall;
  const called = call?.index,
    calling = !!call;
  return (
    <View
      style={StyleSheet.absoluteFill}
      onLayout={(e) => setSize(e.nativeEvent.layout)}
    >
      {size.width > 0 && (
        <>
          <View
            pointerEvents="none"
            style={[
              styles.rail,
              {
                left: left - 16,
                top: top - 16,
                width: width + 32,
                height: height + 32,
                backgroundColor: skin.wood,
                borderColor: skin.metal,
              },
            ]}
          />
          <View
            accessibilityLabel="Pool table, compatibility view"
            style={{
              position: "absolute",
              left,
              top,
              width,
              height,
              backgroundColor: skin.cloth,
            }}
            // Pocket centres sit past the cloth edge; their tap targets reach over the rail.
            hitSlop={Math.max(left, top) + 20}
            {...responder.panHandlers}
          >
            <View pointerEvents="none" style={StyleSheet.absoluteFill}>
              <LinearGradient
                style={StyleSheet.absoluteFill}
                colors={["#081e2880", "#ffffff09", "#ffffff11", "#000a1575"]}
                locations={[0, 0.12, 0.72, 1]}
              />
              {[1, 2, 3, 5, 6, 7].map((n) => (
                <React.Fragment key={n}>
                  {[-9, height + 6].map((y) => (
                    <View
                      key={y}
                      style={{
                        position: "absolute",
                        left: (n * width) / 8 - 1.5,
                        top: y,
                        width: 3,
                        height: 3,
                        transform: [{ rotate: "45deg" }],
                        backgroundColor: "#f6e7c2",
                      }}
                    />
                  ))}
                </React.Fragment>
              ))}
              <View
                style={{
                  position: "absolute",
                  left: width / 4,
                  top: 0,
                  width: 1,
                  height,
                  backgroundColor: "#ffffff80",
                }}
              />
              {session.drill === "lucky" &&
                [...LUCKY.rings].reverse().map((r, k) => {
                  const i = LUCKY.rings.length - 1 - k,
                    d = 2 * r * scale;
                  return (
                    <View
                      key={r}
                      style={{
                        position: "absolute",
                        left: (session.aimTarget.x + H) * scale - d / 2,
                        top: (session.aimTarget.z + W) * scale - d / 2,
                        width: d,
                        height: d,
                        borderRadius: d / 2,
                        borderWidth: 1.5,
                        borderColor: "#fff3cfd9",
                        backgroundColor: luckyColors[i] + (i ? "2b" : "99"),
                      }}
                    />
                  );
                })}
              {pockets.map((p, i) => {
                // A half disc whose flat edge is the drop line: black only where a ball has gone in.
                const [x, z] = lip(p),
                  a = (p.nx ? 1.9 : 1.55) * R * scale;
                return (
                  <View
                    key={i}
                    style={{
                      position: "absolute",
                      left: (x + H) * scale - a,
                      top: (z + W) * scale - a,
                      width: 2 * a,
                      height: a,
                      borderTopLeftRadius: a,
                      borderTopRightRadius: a,
                      backgroundColor: "#020609",
                      transformOrigin: "50% 100%",
                      transform: [{ rotate: `${Math.atan2(p.nx, -p.nz)}rad` }],
                    }}
                  />
                );
              })}
              {calling &&
                pockets.map((p, i) => {
                  const on = pocketIndex(p.x, p.z) === called,
                    d = 2 * (p.r + 0.02) * scale;
                  return showPocket(call, pocketIndex(p.x, p.z)) ? (
                    <View
                      key={`call${i}`}
                      style={{
                        position: "absolute",
                        left: (p.x + H) * scale - d / 2,
                        top: (p.z + W) * scale - d / 2,
                        width: d,
                        height: d,
                        borderRadius: d / 2,
                        borderWidth: on ? 4 : 1.5,
                        borderColor: on
                          ? call?.kind === "auto"
                            ? "#52ebff"
                            : "#ffce36"
                          : "#d4f2ff99",
                        boxShadow: on
                          ? call?.kind === "auto"
                            ? "0 0 9px #52ebff"
                            : "0 0 10px #ffbd21"
                          : undefined,
                        transform: [
                          {
                            scale: on
                              ? 1.1 + 0.06 * Math.sin(Date.now() * 0.0048)
                              : 0.94,
                          },
                        ],
                      }}
                    />
                  ) : null;
                })}
              {guide && (
                <View
                  style={{
                    position: "absolute",
                    left: (cue.x + H) * scale,
                    top: (cue.z + W) * scale - 2.5,
                    width: scale * 1.42,
                    height: 5,
                    transformOrigin: "left center",
                    transform: [
                      { rotate: session.angle + Math.PI + "rad" },
                      {
                        translateX: (R + 0.018 + session.power * 0.28) * scale,
                      },
                    ],
                  }}
                >
                  <LinearGradient
                    start={{ x: 0, y: 0 }}
                    end={{ x: 1, y: 0 }}
                    colors={[
                      "#455b78",
                      "#fdf3de",
                      "#e1b577",
                      "#71543b",
                      "#311f18",
                    ]}
                    locations={[0, 0.015, 0.48, 0.72, 1]}
                    style={{
                      flex: 1,
                      borderRadius: 3,
                      boxShadow: "0 3px 3px #00000066",
                    }}
                  />
                </View>
              )}
              {guide && (
                <View
                  style={{
                    position: "absolute",
                    left: (cue.x + H) * scale,
                    top: (cue.z + W) * scale - 1,
                    width: guide.distance * scale,
                    height: 2,
                    backgroundColor: guide.warning ? "#ff795f" : "#ffffffa0",
                    transformOrigin: "left center",
                    transform: [{ rotate: `${session.angle}rad` }],
                  }}
                />
              )}
              {session.cueInHand &&
                (() => {
                  const spot = session.inHandSpot();
                  return (
                    <View
                      style={{
                        position: "absolute",
                        left: (spot.x + H) * scale - diameter / 2,
                        top: (spot.z + W) * scale - diameter / 2,
                        width: diameter,
                        height: diameter,
                        borderRadius: diameter,
                        backgroundColor: "#faf9f2",
                        opacity: 0.55,
                      }}
                    />
                  );
                })()}
              {ghost && !ghost.pocketed && !session.replaying && (
                <View
                  style={{
                    position: "absolute",
                    left: (ghost.x + H) * scale - diameter / 2,
                    top: (ghost.z + W) * scale - diameter / 2,
                    width: diameter,
                    height: diameter,
                    borderRadius: diameter,
                    backgroundColor: "#9fe8ff",
                    opacity: 0.35,
                  }}
                />
              )}
              {ring && (
                <View
                  style={{
                    position: "absolute",
                    left: (ring.x + H) * scale - diameter * 0.9,
                    top: (ring.z + W) * scale - diameter * 0.9,
                    width: diameter * 1.8,
                    height: diameter * 1.8,
                    borderRadius: diameter,
                    borderWidth: Math.max(2, diameter * 0.2),
                    borderColor: "#ffd98a",
                    opacity: 0.6 + 0.3 * Math.sin(Date.now() / 250),
                  }}
                />
              )}
              {session.world.balls
                .filter(
                  (ball) => !ball.pocketed || drops.age(ball.id) < DROP_SECONDS,
                )
                .map((b, i) => {
                  const old =
                    session.previous[i]?.id === b.id
                      ? session.previous[i]
                      : (session.previous.find((p) => p.id === b.id) ?? b);
                  const a = session.running ? session.alpha : 1;
                  const sink = b.pocketed ? sinkPose(b, drops.age(b.id)) : null;
                  const ball = {
                    id: b.id,
                    ...(sink ??
                      (b.id === 0 && slide
                        ? slide
                        : {
                            x: old.x + (b.x - old.x) * a,
                            z: old.z + (b.z - old.z) * a,
                          })),
                  };
                  return (
                    <View
                      key={ball.id}
                      style={[
                        styles.ball,
                        {
                          opacity: sink?.opacity ?? 1,
                          transform: [{ scale: sink?.scale ?? 1 }],
                          left: (ball.x + H) * scale - diameter / 2,
                          top: (ball.z + W) * scale - diameter / 2,
                          width: diameter,
                          height: diameter,
                          borderRadius: diameter / 2,
                          backgroundColor:
                            ball.id > 8 ? "#faf9f2" : ballColors[ball.id],
                        },
                      ]}
                    >
                      {ball.id > 8 && (
                        <View
                          style={{
                            position: "absolute",
                            top: diameter * 0.24,
                            width: diameter,
                            height: diameter * 0.52,
                            backgroundColor: ballColors[ball.id],
                          }}
                        />
                      )}
                      <LinearGradient
                        colors={["#ffffff65", "#ffffff00", "#01051496"]}
                        start={{ x: 0.22, y: 0 }}
                        end={{ x: 0.63, y: 1 }}
                        style={StyleSheet.absoluteFill}
                      />
                      <View
                        style={{
                          position: "absolute",
                          top: diameter * 0.09,
                          left: diameter * 0.23,
                          width: diameter * 0.28,
                          height: diameter * 0.12,
                          borderRadius: 4,
                          backgroundColor: "#ffffffe0",
                        }}
                      />
                      {ball.id > 0 && (
                        <View
                          style={{
                            width: diameter * 0.48,
                            height: diameter * 0.48,
                            borderRadius: diameter / 2,
                            backgroundColor: "#faf9f2",
                            alignItems: "center",
                            justifyContent: "center",
                          }}
                        >
                          <Text
                            style={{
                              fontSize: Math.max(6, diameter * 0.28),
                              fontWeight: "800",
                              color: "#111",
                            }}
                          >
                            {ball.id}
                          </Text>
                        </View>
                      )}
                    </View>
                  );
                })}
              {forbidden && (
                <View
                  pointerEvents="none"
                  style={{
                    position: "absolute",
                    left: (forbidden.x + H) * scale - warningRadius,
                    top: (forbidden.z + W) * scale - warningRadius,
                    width: 2 * warningRadius,
                    height: 2 * warningRadius,
                    borderRadius: warningRadius,
                    borderWidth: Math.max(1.8, diameter * 0.13),
                    borderColor: "#ff5d48",
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <View
                    style={{
                      width: diameter * 1.22,
                      height: Math.max(1.8, diameter * 0.12),
                      backgroundColor: "#ff5d48",
                      transform: [{ rotate: "-45deg" }],
                    }}
                  />
                </View>
              )}
            </View>
          </View>
        </>
      )}
    </View>
  );
}
const styles = StyleSheet.create({
  rail: { position: "absolute", borderWidth: 3, borderRadius: 22 },
  ball: {
    position: "absolute",
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
    borderWidth: 1,
    borderColor: "#00000060",
    boxShadow: "2px 3px 2px #00000066",
  },
});
