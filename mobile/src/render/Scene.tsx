import {
  AIM_BACK,
  AIM_HEIGHT,
  aimLookAhead,
  blocksAimCamera,
  cueElevation,
} from "./cuePose";
import { aimPreview } from "./aimGuide";
import CityInlay from "./CityInlay";
import React, { useMemo, useRef, useEffect, useSyncExternalStore } from "react";
import { Platform } from "react-native";
import {
  useFrame,
  useThree,
  ThreeEvent,
  ThreeElements,
} from "@react-three/fiber";
import * as T from "three";
import meshData from "../../assets/models/table-mesh.json";
import { session, skins } from "../game/session";
import { grabAim, dragAim, type AimDrag } from "../game/stroke";
import { R, H, W, LUCKY, pocketIndex } from "../physics/engine";
import {
  pockets,
  opening,
  lip,
  DropClock,
  DROP_SECONDS,
  sinkPose,
  showPocket,
} from "./pockets";
import {
  luckyColors,
  ballTexture,
  grain,
  shadowTexture,
  clothSurface,
  floorTexture,
} from "./textures";
const spinQ = new T.Quaternion();
// Development only: tags the session's diagnostic lines with the device they came from.
if (__DEV__) (globalThis as any).__cmTag = Platform.OS;
const BALL_IDS = Array.from({ length: 16 }, (_, i) => i);
function SurfaceMaterial(props: ThreeElements["meshStandardMaterial"]) {
  if (Platform.OS === "web") return <meshStandardMaterial {...props} />;
  // Phong keeps wood/metal highlights without the costly PBR shader on EXGL's
  // software simulator driver. The physics and table geometry stay identical.
  return (
    <meshPhongMaterial
      color={props.color}
      map={props.map}
      bumpMap={props.bumpMap}
      bumpScale={props.bumpScale}
      side={props.side}
      shininess={Math.max(1, (1 - Number(props.roughness ?? 0.6)) * 65)}
      specular={Number(props.roughness ?? 0) > 0.78 ? "#141f21" : "#706554"}
    />
  );
}
// Three shaded lamps over the table, as in a real pool hall. Their positions drive both the
// light and the direction each ball's soft shadow falls.
export const lamps = [-0.82, 0, 0.82].map((x) => new T.Vector3(x, 1.05, 0));
/** A dark room whose only bright features are the lamp panels, so balls reflect lamps, not a studio. */
function hallEnvironment() {
  const room = new T.Scene();
  const box = new T.Mesh(
    new T.BoxGeometry(12, 5, 8),
    new T.MeshBasicMaterial({ color: "#16120e", side: T.BackSide }),
  );
  box.position.y = 1.5;
  room.add(box);
  const floor = new T.Mesh(
    new T.PlaneGeometry(3, 1.6),
    new T.MeshBasicMaterial({ color: "#0d3a2a" }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -0.05;
  room.add(floor);
  for (const l of lamps) {
    const panel = new T.Mesh(
      new T.PlaneGeometry(0.3, 0.19),
      new T.MeshBasicMaterial({ color: new T.Color(26, 24, 21) }),
    );
    panel.rotation.x = Math.PI / 2;
    panel.position.set(l.x, 1.2, l.z);
    room.add(panel);
  }
  const rim = new T.Mesh(
    new T.PlaneGeometry(10, 0.6),
    new T.MeshBasicMaterial({ color: new T.Color(0.5, 0.42, 0.32) }),
  );
  rim.position.set(0, 2.4, -3.9);
  room.add(rim);
  return room;
}
function Lighting() {
  const { gl, scene } = useThree();
  useEffect(() => {
    // Neutral keeps ivory white and ball colours true; ACES greys the cue ball.
    gl.toneMapping = T.NeutralToneMapping;
    gl.toneMappingExposure = 1.15;
  }, [gl]);
  const spots = useMemo(
    () =>
      lamps.map((l) => {
        const spot = new T.SpotLight("#fff2dc", 2.9, 5, 0.8, 1, 2);
        spot.position.copy(l);
        // No shadow maps: the lamps are almost overhead, so a real shadow hides under its own
        // ball from this camera. The ball meshes carry a drawn contact shadow instead.
        // The target must live in the graph or its world matrix never updates.
        spot.target.position.set(0, -l.y, 0);
        spot.add(spot.target);
        return spot;
      }),
    [],
  );
  useEffect(() => {
    // EXGL simulators can expose WebGL2 without float colour render targets.
    // PMREM needs those targets; baking the room must not block the playable table.
    // Native lighting uses the lamps directly, without the expensive room bake.
    if (Platform.OS !== "web") return;
    const pm = new T.PMREMGenerator(gl);
    const room = hallEnvironment();
    const env = pm.fromScene(room, 0.02, 0.1, 100, { size: 256 });
    scene.environment = env.texture;
    scene.environmentIntensity = 0.55;
    // The same hall stands in for the room behind the table in the aim camera.
    scene.background = env.texture;
    scene.backgroundBlurriness = 0.55;
    scene.backgroundIntensity = 0.32;
    return () => {
      scene.environment = null;
      scene.background = null;
      env.dispose();
      room.traverse((o) => {
        const m = o as T.Mesh;
        m.geometry?.dispose();
        (m.material as T.Material | undefined)?.dispose();
      });
      pm.dispose();
    };
  }, [gl, scene]);
  return (
    <>
      <hemisphereLight
        args={["#fff1d8", "#0b1712", Platform.OS === "web" ? 0.34 : 0.65]}
      />
      {/* Lamp spill that reaches the rails and the players' side of the table. */}
      <directionalLight
        position={[0.3, 2, 1.4]}
        intensity={Platform.OS === "web" ? 0.35 : 0.65}
        color="#ffe7c4"
      />
      {spots.map((spot, i) => (
        <primitive key={i} object={spot} />
      ))}
    </>
  );
}
function Table() {
  const skin = skins[session.skin];
  const textures = useMemo(
    () => ({
      cloth: clothSurface(),
      weave: grain("cloth"),
      wood: grain("wood"),
    }),
    [],
  );
  const geometries = useMemo(
    () =>
      Object.entries(meshData).map(([name, data]) => {
        const g = new T.BufferGeometry();
        g.setAttribute(
          "position",
          new T.Float32BufferAttribute(data.positions, 3),
        );
        g.setAttribute("normal", new T.Float32BufferAttribute(data.normals, 3));
        const uv = [];
        for (let i = 0; i < data.positions.length; i += 3)
          uv.push(
            data.positions[i] / 2.8 + 0.5,
            data.positions[i + 2] / 1.5 + 0.5,
          );
        g.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
        return { name, g };
      }),
    [],
  );
  return (
    <group>
      {geometries.map(({ name, g }) => (
        <mesh key={name} geometry={g}>
          {name === "cloth" || name === "cushion" || name === "leather" ? (
            <SurfaceMaterial
              roughness={0.95}
              envMapIntensity={0.12}
              bumpMap={
                name === "cloth" || name === "cushion" ? textures.weave : null
              }
              bumpScale={0.0009}
              color={
                name === "cloth"
                  ? skin.cloth
                  : name === "cushion"
                    ? skin.cushion
                    : "#394039"
              }
              map={name === "cloth" ? textures.cloth : null}
              side={name === "cushion" ? T.DoubleSide : T.FrontSide}
            />
          ) : (
            <SurfaceMaterial
              color={
                (
                  {
                    cloth: skin.cloth,
                    cushion: skin.cushion,
                    wood: skin.wood,
                    body: "#151c1b",
                    brass: skin.metal,
                    leather: "#070b0a",
                    ivory: skin.inlay,
                  } as any
                )[name]
              }
              roughness={
                name === "cloth" || name === "cushion"
                  ? 0.92
                  : name === "wood"
                    ? 0.38
                    : name === "brass"
                      ? 0.4
                      : 0.6
              }
              metalness={name === "brass" ? 0.5 : 0.04}
              map={
                name === "cloth"
                  ? textures.cloth
                  : name === "wood"
                    ? textures.wood
                    : null
              }
              bumpMap={name === "cloth" ? textures.cloth : null}
              bumpScale={0.00005}
              envMapIntensity={
                name === "leather"
                  ? 0.08
                  : name === "cloth"
                    ? 0.25
                    : name === "wood"
                      ? 1.1
                      : 0.65
              }
              side={name === "cushion" ? T.DoubleSide : T.FrontSide}
            />
          )}
        </mesh>
      ))}
      {/* cloth spots, inset rather than an obstructive logo */}
      {[-H / 2, H / 2].map((x) => (
        <mesh key={x} position={[x, 0.0009, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[0.0028, 0.004, 24]} />
          <meshBasicMaterial color="#a4bbae" transparent opacity={0.45} />
        </mesh>
      ))}
    </group>
  );
}
/**
 * Pocket trim. Overhead, the modelled mouth reads as a muddle of cloth shelf, cushion ends and
 * liner, so each mouth is covered by a black opening that sits above the shelf but below the
 * balls, framed by a metal cap arc on the rail top in the venue's finish. The black starts at the
 * line where a ball drops (pockets.ts): a ball that has not gone in never sits on it.
 */
function Pockets() {
  const skin = skins[session.skin];
  const openings = useMemo(
    () =>
      pockets.map(
        (p) =>
          new T.ShapeGeometry(
            new T.Shape(opening(p).map(([u, v]) => new T.Vector2(u, -v))),
          ),
      ),
    [],
  );
  return (
    <group>
      {pockets.map(({ x, z, r }, i) => (
        <group key={i} position={[x, 0, z]}>
          <mesh
            rotation={[-Math.PI / 2, 0, 0]}
            position={[0, 0.004, 0]}
            renderOrder={1}
            geometry={openings[i]}
          >
            <meshBasicMaterial color="#04060a" toneMapped={false} />
          </mesh>
          <mesh
            rotation={[-Math.PI / 2, 0, -Math.atan2(z, x) - Math.PI * 0.58]}
            position={[0, 0.0665, 0]}
          >
            <ringGeometry
              args={[r - 0.008, r + 0.012, 32, 1, 0, Math.PI * 1.12]}
            />
            <SurfaceMaterial
              color={skin.metal}
              metalness={0.4}
              roughness={0.24}
              envMapIntensity={1.3}
            />
          </mesh>
        </group>
      ))}
    </group>
  );
}
function Balls() {
  const contactShadow = useMemo(() => shadowTexture(), []);
  const meshes = useRef<(T.Mesh | null)[]>([]),
    contacts = useRef<(T.Mesh | null)[]>([]),
    shadows = useRef<(T.Mesh | null)[]>([]);
  const drops = useMemo(() => new DropClock(), []);
  const meshCheck = useRef({ tick: 0, last: "" });
  useFrame((_, dt) => {
    drops.step(
      session.world.balls,
      dt * (session.replaying ? 0.4 : 1),
      session.snapDrops,
    );
    session.snapDrops = false;
    const seen = new Set<number>();
    for (let i = 0; i < session.world.balls.length; i++) {
      const b = session.world.balls[i],
        m = meshes.current[b.id],
        shadow = shadows.current[b.id],
        contact = contacts.current[b.id];
      seen.add(b.id);
      if (!m) continue;
      const old = session.previous.find((p) => p.id === b.id) || b,
        a = session.running ? session.alpha : 1;
      const d = drops.age(b.id);
      m.visible = d < DROP_SECONDS;
      let x = old.x + (b.x - old.x) * a,
        z = old.z + (b.z - old.z) * a;
      const slide = b.id === 0 ? session.glidePoint() : null;
      if (slide) ({ x, z } = slide);
      const sink = b.pocketed ? sinkPose(b, d) : null;
      if (sink) ({ x, z } = sink);
      m.scale.setScalar(sink?.scale ?? 1);
      m.position.set(x, sink?.y ?? R, z);
      m.quaternion.set(old.qx, old.qy, old.qz, old.qw);
      spinQ.set(b.qx, b.qy, b.qz, b.qw);
      m.quaternion.slerp(spinQ, a);
      if (sink) {
        m.rotateX(sink.nz * sink.roll);
        m.rotateZ(-sink.nx * sink.roll);
      }
      if (contact) {
        contact.visible = !b.pocketed;
        contact.position.set(x, 0.0009, z);
      }
      if (shadow) {
        shadow.visible = !b.pocketed;
        shadow.position.set(
          x + R * (0.22 + (0.27 * x) / H),
          0.00085,
          z + R * (0.37 + (0.23 * z) / W),
        );
      }
    }
    // Balls that left the table with a drill switch keep their meshes but must not linger.
    for (let id = 0; id < 16; id++)
      if (!seen.has(id))
        for (const list of [meshes, shadows, contacts]) {
          const m = list.current[id];
          if (m) m.visible = false;
        }
    if (__DEV__ && ++meshCheck.current.tick % 60 === 0) {
      const problems: string[] = [];
      for (let id = 0; id < 16; id++) {
        const b = session.world.balls.find((x) => x.id === id),
          m = meshes.current[id];
        if (b && !b.pocketed) {
          if (!m) problems.push(`${id}:nomesh`);
          else if (!m.visible) problems.push(`${id}:hidden`);
          else if (
            ![m.position.x, m.position.y, m.position.z].every(Number.isFinite)
          )
            problems.push(`${id}:nan`);
        } else if (!b && m?.visible) problems.push(`${id}:ghost`);
      }
      const line = problems.join(" ");
      if (line !== meshCheck.current.last) {
        meshCheck.current.last = line;
        console.info("CueMaster mesh check", Platform.OS, line || "ok");
      }
    }
  });
  return (
    <group>
      {BALL_IDS.map((id) => {
        // Every id keeps a mesh: the rack changes under this component without a re-render (a
        // drill switch, a new match), and a ball without a mesh is simply never drawn.
        const b = session.world.balls.find((x) => x.id === id) ?? {
          id,
          x: 0,
          z: 0,
        };
        return (
          <React.Fragment key={b.id}>
            <mesh
              ref={(m) => {
                meshes.current[b.id] = m;
              }}
              position={[b.x, R, b.z]}
              rotation={[Math.PI / 2, 0.15, 0]}
            >
              <sphereGeometry
                args={[
                  R,
                  Platform.OS === "web" ? 48 : 24,
                  Platform.OS === "web" ? 32 : 16,
                ]}
              />
              {Platform.OS === "web" ? (
                <meshPhysicalMaterial
                  map={ballTexture(b.id)}
                  roughness={0.22}
                  metalness={0}
                  clearcoat={1}
                  clearcoatRoughness={0.04}
                  envMapIntensity={1.1}
                />
              ) : (
                <meshPhongMaterial
                  map={ballTexture(b.id)}
                  shininess={92}
                  specular="#fff9ef"
                />
              )}
            </mesh>
            <mesh
              ref={(m) => {
                shadows.current[b.id] = m;
              }}
              renderOrder={2}
              rotation={[-Math.PI / 2, 0, 0]}
              position={[b.x, 0.00085, b.z]}
            >
              <planeGeometry args={[R * 3.1, R * 3.1]} />
              <meshBasicMaterial
                map={contactShadow}
                color="#ffffff"
                transparent
                opacity={0.8}
                depthWrite={false}
              />
            </mesh>
            <mesh
              ref={(m) => {
                contacts.current[b.id] = m;
              }}
              renderOrder={3}
              rotation={[-Math.PI / 2, 0, 0]}
              position={[b.x, 0.0009, b.z]}
            >
              <planeGeometry args={[R * 1.9, R * 1.9]} />
              <meshBasicMaterial
                map={contactShadow}
                color="#ffffff"
                transparent
                opacity={1}
                depthWrite={false}
              />
            </mesh>
          </React.Fragment>
        );
      })}
    </group>
  );
}
/** The leader's cue ball, run on the parallel ghost table. Translucent so it never reads as play. */
function GhostBall() {
  const mesh = useRef<T.Mesh>(null);
  useFrame(() => {
    const m = mesh.current,
      g = session.ghost;
    if (!m) return;
    const b = g?.world.balls.find((b) => b.id === 0);
    m.visible = !!b && !b.pocketed && !session.replaying;
    if (b) m.position.set(b.x, R, b.z);
  });
  return (
    <mesh ref={mesh} visible={false} renderOrder={4}>
      <sphereGeometry args={[R * 1.02, 24, 16]} />
      <meshBasicMaterial
        color="#9fe8ff"
        transparent
        opacity={0.38}
        depthWrite={false}
      />
    </mesh>
  );
}
/**
 * Before a call, mark available mouths. Once chosen, light only that pocket
 * (the rival's too, once their shot is struck). Tapping a pocket calls it.
 */
function PocketCalls() {
  const halos = useRef<(T.Mesh | null)[]>([]);
  const rings = useRef<(T.Mesh | null)[]>([]);
  useFrame(({ clock }) => {
    const call = session.pocketCall;
    const pulse = (1 + Math.sin(clock.elapsedTime * 4.8)) * 0.5;
    pockets.forEach((q, k) => {
      const m = rings.current[k],
        halo = halos.current[k];
      if (!m || !halo) return;
      const on = call?.index === pocketIndex(q.x, q.z);
      const color = call?.kind === "auto" ? "#52ebff" : "#ffce36";
      m.visible = showPocket(call, pocketIndex(q.x, q.z));
      const mat = m.material as T.MeshBasicMaterial;
      mat.color.set(on ? color : "#d4f2ff");
      mat.opacity = on ? 1 : 0.48;
      m.scale.setScalar(on ? 1 : 0.88);
      halo.visible = on;
      const glow = halo.material as T.MeshBasicMaterial;
      glow.color.set(color);
      glow.opacity = 0.92 - 0.62 * pulse;
      halo.scale.setScalar(1.17 + 0.21 * pulse);
    });
  });
  return (
    <group>
      {pockets.map((q, k) => (
        <React.Fragment key={k}>
          <mesh
            ref={(m) => {
              rings.current[k] = m;
            }}
            position={[q.x, 0.075, q.z]}
            rotation={[-Math.PI / 2, 0, 0]}
            renderOrder={6}
            visible={false}
          >
            <ringGeometry args={[q.r + 0.003, q.r + 0.026, 64]} />
            <meshBasicMaterial
              transparent
              depthWrite={false}
              toneMapped={false}
            />
          </mesh>
          <mesh
            ref={(m) => {
              halos.current[k] = m;
            }}
            position={[q.x, 0.076, q.z]}
            rotation={[-Math.PI / 2, 0, 0]}
            visible={false}
            renderOrder={7}
          >
            <ringGeometry args={[q.r + 0.016, q.r + 0.026, 64]} />
            <meshBasicMaterial
              transparent
              depthTest={false}
              depthWrite={false}
              toneMapped={false}
            />
          </mesh>
          {/* The tap target, wider than the ring; it lets taps through when no call is open. */}
          <mesh
            position={[q.x, 0.076, q.z]}
            rotation={[-Math.PI / 2, 0, 0]}
            onPointerDown={(e) => {
              if (
                session.callPocket(pocketIndex(q.x, q.z)) ||
                session.pocketCall?.kind === "last"
              )
                e.stopPropagation();
            }}
          >
            <circleGeometry args={[q.r + 0.072, 24]} />
            <meshBasicMaterial transparent opacity={0} depthWrite={false} />
          </mesh>
        </React.Fragment>
      ))}
    </group>
  );
}
/** A scratched cue ball "in hand", drawn at the head spot so the table never looks empty. */
function InHandBall() {
  const mesh = useRef<T.Mesh>(null);
  useFrame(({ clock }) => {
    const m = mesh.current;
    if (!m) return;
    m.visible = session.cueInHand;
    if (!m.visible) return;
    const spot = session.inHandSpot();
    m.position.set(spot.x, R, spot.z);
    (m.material as T.MeshBasicMaterial).opacity =
      0.45 + 0.25 * Math.sin(clock.elapsedTime * 4);
  });
  return (
    <mesh ref={mesh} visible={false} renderOrder={4}>
      <sphereGeometry args={[R, 24, 16]} />
      <meshBasicMaterial
        color="#fbfaf3"
        transparent
        opacity={0.6}
        depthWrite={false}
      />
    </mesh>
  );
}
/** Ball in hand after a foul: a ring pulses round the cue ball (or the ghost) while it can move. */
function InHandRing() {
  const mesh = useRef<T.Mesh>(null);
  useFrame(({ clock }) => {
    const m = mesh.current;
    if (!m) return;
    m.visible = session.showsInHand;
    if (!m.visible) return;
    const cue = session.world.balls.find((b) => b.id === 0)!;
    const at = cue.pocketed ? session.inHandSpot() : cue;
    const pulse = Math.sin(clock.elapsedTime * 4);
    m.position.set(at.x, 0.004, at.z);
    m.scale.setScalar(1 + 0.12 * pulse);
    (m.material as T.MeshBasicMaterial).opacity = 0.6 + 0.3 * pulse;
  });
  return (
    <mesh
      ref={mesh}
      rotation={[-Math.PI / 2, 0, 0]}
      visible={false}
      renderOrder={5}
    >
      <ringGeometry args={[R * 1.35, R * 1.75, 48]} />
      <meshBasicMaterial
        color="#ffd98a"
        transparent
        opacity={0.8}
        depthWrite={false}
      />
    </mesh>
  );
}
function Rod({
  length,
  radius,
  color,
  position,
  metalness = 0,
}: {
  length: number;
  radius: number;
  color: string;
  position: number;
  metalness?: number;
}) {
  return (
    <mesh position={[-position, 0, 0]} rotation={[0, 0, -Math.PI / 2]}>
      <cylinderGeometry args={[radius * 0.74, radius, length, 16]} />
      <meshStandardMaterial
        color={color}
        roughness={0.3}
        metalness={metalness}
      />
    </mesh>
  );
}
function Aim() {
  const cue = useRef<T.Group>(null),
    guide = useRef<T.Group>(null),
    line = useRef<T.Mesh>(null),
    ghost = useRef<T.Mesh>(null),
    objectLine = useRef<T.Mesh>(null),
    cueLine = useRef<T.Mesh>(null),
    forbidden = useRef<T.Group>(null);
  useFrame(() => {
    const b = session.world.balls.find((b) => b.id === 0);
    if (!b || !cue.current || !guide.current) return;
    const elapsed = session.world.time - session.shotStartTime;
    const preview = aimPreview(session);
    guide.current.visible = !!preview;
    cue.current.visible =
      (!session.running || elapsed < 0.09) &&
      !session.placement &&
      !session.gliding &&
      !b.pocketed &&
      !session.progress.finished &&
      !session.progress.breakChoice;
    const angle = session.angle,
      dx = Math.cos(angle),
      dz = Math.sin(angle);
    const origin = session.running
      ? session.saved?.find((b) => b.id === 0) || b
      : b;
    const tipY = R + session.top * R * 0.5;
    const elevation = cueElevation(origin.x, origin.z, angle, tipY);
    if (session.camera === "aim" && blocksAimCamera(elevation, tipY))
      cue.current.visible = false;
    cue.current.rotation.set(0, -angle, -elevation, "YXZ");
    const pull = session.running
      ? (session.lastShot?.power || 0) *
          0.28 *
          Math.max(0, 1 - elapsed / 0.025) -
        0.015 * Math.min(1, elapsed / 0.09)
      : session.power * 0.28;
    const offset = R + 0.018 + pull * Math.cos(elevation),
      lateral = session.side * R * 0.5;
    cue.current.position.set(
      origin.x - dx * offset - dz * lateral,
      tipY + pull * Math.sin(elevation),
      origin.z - dz * offset + dx * lateral,
    );
    if (!preview) return;
    const { distance: dist, hit, warning } = preview;
    if (forbidden.current) {
      forbidden.current.visible = !!warning && !!hit;
      if (hit) forbidden.current.position.set(hit.x, R * 2 + 0.014, hit.z);
    }
    if (line.current)
      (line.current.material as T.MeshBasicMaterial).color.set(
        warning ? "#ff795f" : "#f4f6ef",
      );
    const gx = b.x + dx * dist,
      gz = b.z + dz * dist;
    if (line.current) {
      line.current.position.set(
        b.x + (dx * (dist + R)) / 2,
        0.003,
        b.z + (dz * (dist + R)) / 2,
      );
      line.current.rotation.set(-Math.PI / 2, 0, -angle);
      line.current.scale.set(Math.max(0.001, dist - R), 1, 1);
    }
    if (ghost.current) {
      ghost.current.position.set(gx, 0.002, gz);
      ghost.current.visible = !!hit;
    }
    if (objectLine.current) {
      objectLine.current.visible = !!hit && !warning;
      if (hit) {
        const a = Math.atan2(hit.z - gz, hit.x - gx);
        const reach = session.activeCue.aim;
        const ex = Math.cos(a),
          ez = Math.sin(a);
        const boundary = Math.min(
          ex > 0 ? (H - hit.x) / ex : ex < 0 ? (-H - hit.x) / ex : 99,
          ez > 0 ? (W - hit.z) / ez : ez < 0 ? (-W - hit.z) / ez : 99,
        );
        const length = Math.max(0.01, Math.min(reach, boundary));
        objectLine.current.scale.x = length;
        objectLine.current.position.set(
          hit.x + (Math.cos(a) * length) / 2,
          0.003,
          hit.z + (Math.sin(a) * length) / 2,
        );
        objectLine.current.rotation.set(-Math.PI / 2, 0, -a);
      }
    }
    if (cueLine.current) {
      cueLine.current.visible = !!hit && !warning;
      if (hit) {
        // Cue ball leaves along the tangent line; follow/draw bends it towards/away from the object line.
        // ponytail: first-order preview only, the solver decides the real path.
        const nx = hit.x - gx,
          nz = hit.z - gz,
          nl = Math.hypot(nx, nz) || 1,
          ux = nx / nl,
          uz = nz / nl,
          c = dx * ux + dz * uz;
        let tx = dx - c * ux,
          tz = dz - c * uz;
        const tl = Math.hypot(tx, tz);
        tx = tl > 1e-6 ? tx / tl : 0;
        tz = tl > 1e-6 ? tz / tl : 0;
        const bend = c * session.top * 0.7,
          px = tx * tl + ux * bend,
          pz = tz * tl + uz * bend,
          pl = Math.hypot(px, pz);
        const length =
          Math.min(0.22, 0.05 + pl * 0.2) * (session.activeCue.aim / 0.24);
        cueLine.current.visible = pl > 0.02 && !warning;
        const a = Math.atan2(pz, px);
        cueLine.current.scale.x = Math.max(0.01, length);
        cueLine.current.position.set(
          gx + (Math.cos(a) * length) / 2,
          0.003,
          gz + (Math.sin(a) * length) / 2,
        );
        cueLine.current.rotation.set(-Math.PI / 2, 0, -a);
      }
    }
  });
  return (
    <>
      <group ref={cue}>
        <Rod length={0.68} radius={0.0091} color="#c8ad7d" position={0.34} />
        <Rod
          length={0.43}
          radius={0.0148}
          color={session.activeCue.color}
          position={0.895}
        />
        <Rod length={0.23} radius={0.0151} color="#132436" position={0.945} />
        <Rod
          length={0.012}
          radius={0.0154}
          color="#ecce89"
          position={0.814}
          metalness={0.68}
        />
        <Rod
          length={0.009}
          radius={0.0154}
          color="#e6c589"
          position={1.067}
          metalness={0.72}
        />
        <Rod length={0.023} radius={0.0154} color="#101212" position={1.113} />
        <Rod length={0.035} radius={0.008} color="#f4e9ce" position={0.0175} />
        <Rod length={0.009} radius={0.008} color="#62a5a0" position={0.004} />
        <Rod
          length={0.02}
          radius={0.0135}
          color="#d1b575"
          metalness={0.75}
          position={0.695}
        />
      </group>
      <group ref={guide}>
        <group ref={forbidden} rotation={[-Math.PI / 2, 0, 0]}>
          <mesh renderOrder={8}>
            <ringGeometry args={[R * 1.12, R * 1.38, 48]} />
            <meshBasicMaterial
              color="#ff5d48"
              depthTest={false}
              depthWrite={false}
              toneMapped={false}
            />
          </mesh>
          <mesh renderOrder={8} rotation={[0, 0, Math.PI / 4]}>
            <planeGeometry args={[R * 2.45, R * 0.24]} />
            <meshBasicMaterial
              color="#ff5d48"
              depthTest={false}
              depthWrite={false}
              toneMapped={false}
            />
          </mesh>
        </group>

        <mesh ref={line} renderOrder={3} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[1, 0.0055]} />
          <meshBasicMaterial
            color="#f4f6ef"
            toneMapped={false}
            transparent
            opacity={0.95}
            depthWrite={false}
          />
        </mesh>
        <mesh ref={ghost} renderOrder={3} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[R - 0.003, R + 0.0015, 48]} />
          <meshBasicMaterial
            color="#f4f6ef"
            toneMapped={false}
            transparent
            opacity={0.95}
            depthWrite={false}
          />
        </mesh>
        <mesh ref={objectLine} renderOrder={3}>
          <planeGeometry args={[1, 0.0055]} />
          <meshBasicMaterial
            color="#ffd05b"
            toneMapped={false}
            transparent
            opacity={0.95}
            depthWrite={false}
          />
        </mesh>
        <mesh ref={cueLine} renderOrder={3}>
          <planeGeometry args={[1, 0.0045]} />
          <meshBasicMaterial
            color="#f4f6ef"
            toneMapped={false}
            transparent
            opacity={0.6}
            depthWrite={false}
          />
        </mesh>
      </group>
    </>
  );
}
/**
 * Half-extents the camera fits inside the HUD rectangle. The long axis is the cabinet's outer edge
 * (table-mesh.json). The short axis fits a little inside the cabinet (0.79 m), so the table is
 * drawn about 10% bigger and fills the side margins (owner, 27 Nov): the apron's outer edge may
 * tuck a few points under the bands while the pockets and rail sights stay clear.
 */
const TABLE_X = 1.47,
  TABLE_Z = 0.764,
  // A long lens and a slight tilt: the reference reads almost orthographic, which is what keeps
  // it looking like a table seen from above rather than a 3D model on a stage.
  TILT = (7 * Math.PI) / 180;
function Camera() {
  const { camera, size } = useThree();
  const desired = useMemo(() => new T.Vector3(), []);
  const look = useRef(new T.Vector3());
  const placed = useRef(false);
  useFrame((_, dt) => {
    const cam = camera as T.PerspectiveCamera;
    const b =
      session.camera === "aim" && session.world.balls.find((b) => b.id === 0);
    if (b) {
      const ahead = aimLookAhead(size.height, session.hud.bottom, cam.fov);
      const dx = Math.cos(session.angle),
        dz = Math.sin(session.angle);
      cam.up.set(0, 1, 0);
      desired.set(b.x - dx * AIM_BACK, AIM_HEIGHT, b.z - dz * AIM_BACK);
      look.current.set(b.x + dx * ahead, 0, b.z + dz * ahead);
      camera.position.lerp(desired, 1 - Math.exp(-dt * 9));
      camera.lookAt(look.current);
      return;
    }
    // Nearly overhead, tilted just enough to show the cushion faces and the tops of the balls,
    // and fitted so the table fills the HUD-free rectangle (the reference game's framing).
    const hud = session.hud,
      f = ((cam.fov || 30) * Math.PI) / 180,
      c = Math.cos(TILT),
      safeW = Math.max(40, size.width - hud.left - hud.right),
      safeH = Math.max(40, size.height - hud.top - hud.bottom),
      // Pixels per metre measured perpendicular to the view direction.
      ppm = Math.min(
        safeW / (2 * TABLE_X),
        safeH / (2 * TABLE_Z * c + 0.12 * Math.sin(TILT)),
      ),
      dist = size.height / 2 / (Math.tan(f / 2) * ppm),
      offsetX = (hud.left - hud.right) / 2 / ppm,
      offsetZ = (hud.top - hud.bottom) / 2 / ppm / c;
    cam.up.set(0, 1, 0);
    look.current.set(-offsetX, 0, -offsetZ);
    desired.set(-offsetX, dist * c, -offsetZ + dist * Math.sin(TILT));
    // The first picture is already framed; only later changes of view glide.
    camera.position.lerp(desired, placed.current ? 1 - Math.exp(-dt * 9) : 1);
    placed.current = true;
    camera.lookAt(look.current);
  });
  return null;
}
/**
 * Daily Aim uses the same target coordinates as the server.
 * Only that table shows them; the bullseye glows on and off so the eye finds the target.
 */
function LuckyRings() {
  const group = useRef<T.Group>(null);
  const bull = useRef<T.Mesh>(null);
  useFrame(({ clock }) => {
    if (group.current) {
      group.current.visible = session.drill === "lucky";
      group.current.position.set(
        session.aimTarget.x,
        0.0013,
        session.aimTarget.z,
      );
    }
    if (bull.current)
      (bull.current.material as T.MeshBasicMaterial).opacity =
        0.55 + 0.25 * Math.sin(clock.elapsedTime * 3);
  });
  return (
    <group
      ref={group}
      visible={false}
      position={[LUCKY.x, 0.0013, LUCKY.z]}
      rotation={[-Math.PI / 2, 0, 0]}
    >
      {LUCKY.rings.map((r, i) => (
        <React.Fragment key={r}>
          <mesh ref={i ? undefined : bull} renderOrder={2}>
            <ringGeometry args={[i ? LUCKY.rings[i - 1] : 0, r, 96]} />
            <meshBasicMaterial
              color={luckyColors[i]}
              transparent
              opacity={i ? 0.17 : 0.6}
              depthWrite={false}
              toneMapped={false}
            />
          </mesh>
          <mesh renderOrder={3}>
            <ringGeometry args={[r - 0.004, r, 96]} />
            <meshBasicMaterial
              color="#fff3cf"
              transparent
              opacity={0.85}
              depthWrite={false}
              toneMapped={false}
            />
          </mesh>
        </React.Fragment>
      ))}
    </group>
  );
}
/** Permanent head-string marking (owner brief), printed flat on the cloth. Brighter while it restricts placement. */
function HeadString() {
  const mat = useRef<T.MeshBasicMaterial>(null);
  useFrame(() => {
    if (mat.current)
      mat.current.opacity = session.headStringPlacement ? 0.95 : 0.6;
  });
  return (
    <mesh
      rotation={[-Math.PI / 2, 0, 0]}
      position={[-H / 2, 0.0012, 0]}
      renderOrder={2}
    >
      <planeGeometry args={[0.007, 2 * W - 0.02]} />
      <meshBasicMaterial
        ref={mat}
        color="#ffffff"
        transparent
        opacity={0.6}
        depthWrite={false}
        toneMapped={false}
      />
    </mesh>
  );
}
export function Scene({
  onReady,
  active = true,
}: {
  onReady?: () => void;
  active?: boolean;
}) {
  const ready = useRef(false);
  const invalidate = useThree((s) => s.invalidate);
  // A table picked from the collection mid-game recolours at once (the host only re-renders on
  // its own state).
  const city = useSyncExternalStore(session.subscribe, () => session.skin);
  // Switching the frame loop from "never" back to "always" does not restart the scheduler by
  // itself; one requested frame does, after which the loop keeps running on its own.
  useEffect(() => {
    if (active) invalidate();
  }, [active, invalidate]);
  useFrame(({ gl }) => {
    // Canvas.onCreated only means a context exists. Wait for actual scene draws.
    if (!ready.current && gl.info.render.calls > 0) {
      ready.current = true;
      onReady?.();
    }
  });
  const floorShadow = useMemo(() => shadowTexture(), []);
  const floor = useMemo(() => floorTexture(), []);
  const checkFrames = useRef(0);
  const benchmarkReported = useRef(false);
  useFrame(({ gl }) => {
    if (
      (__DEV__ || process.env.EXPO_PUBLIC_NATIVE_BENCHMARK === "1") &&
      ++checkFrames.current === 240
    ) {
      // Native readPixels synchronously drains the EXGL queue and can freeze a
      // software simulator for minutes. Keep framebuffer reads on web only.
      const ctx = gl.getContext(),
        px = new Uint8Array(4),
        size = gl.getDrawingBufferSize(new T.Vector2());
      if (Platform.OS === "web")
        ctx.readPixels(
          Math.floor(size.x / 2),
          Math.floor(size.y / 2),
          1,
          1,
          ctx.RGBA,
          ctx.UNSIGNED_BYTE,
          px,
        );
      console.info(
        "CueMaster render check",
        JSON.stringify({
          frames: 240,
          drawCalls: gl.info.render.calls,
          triangles: gl.info.render.triangles,
          fps: session.fps,
          p95Ms: session.p95,
          centrePixel: Platform.OS === "web" ? Array.from(px) : null,
          buffer: [size.x, size.y],
        }),
      );
      if (
        Platform.OS !== "web" &&
        process.env.EXPO_PUBLIC_NATIVE_BENCHMARK === "1"
      ) {
        session.reset("break");
        session.power = 1;
        session.angle = 0.007;
        session.shoot();
      }
    }
    if (
      (__DEV__ || process.env.EXPO_PUBLIC_NATIVE_BENCHMARK === "1") &&
      Platform.OS !== "web" &&
      process.env.EXPO_PUBLIC_NATIVE_BENCHMARK === "1" &&
      session.lastPerformance &&
      !session.running &&
      !benchmarkReported.current
    ) {
      benchmarkReported.current = true;
      console.info(
        "CueMaster native break benchmark",
        JSON.stringify(session.lastPerformance),
      );
    }
  });
  // Only one renderer owns the physics clock during the warm-up handoff.
  useFrame((_, dt) => {
    if (active && ready.current) session.update(dt);
  }, -1);
  const placingGesture = useRef(false);
  const pointer = useRef<number | null>(null);
  const grab = useRef<AimDrag | null>(null);
  // Native views may be hidden before a lift arrives. A stale touch must not
  // lock the cue when the same table host is used by the next rack.
  useEffect(() => {
    if (!active) {
      pointer.current = null;
      grab.current = null;
      placingGesture.current = false;
    }
  }, [active]);
  const interact = (e: ThreeEvent<PointerEvent>) => {
    if (
      session.running ||
      session.cpuTurn ||
      session.progress.finished ||
      session.progress.breakChoice
    )
      return;
    if (session.placement) {
      session.placeCue(e.point.x, e.point.z, false);
      return;
    }
    const b = session.world.balls.find((b) => b.id === 0)!;
    session.aim(
      dragAim(grab.current, b, e.point, session.angle, session.turnSerial),
    );
  };
  return (
    <>
      <Lighting />
      <Camera />
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.285, 0]}>
        <planeGeometry args={[60, 60]} />
        <meshBasicMaterial color="#081e30" toneMapped={false} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.28, 0]}>
        <planeGeometry args={[8.5, 4.4]} />
        <meshBasicMaterial map={floor} toneMapped={false} />
      </mesh>
      <mesh
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, -0.265, 0]}
        scale={[1.55, 0.93, 1]}
      >
        <planeGeometry args={[2.5, 2.5]} />
        <meshBasicMaterial map={floorShadow} transparent depthWrite={false} />
      </mesh>
      <Pockets />
      <Table />
      <CityInlay city={city} />
      <HeadString />
      <LuckyRings />
      <Balls />
      <GhostBall />
      <InHandBall />
      <InHandRing />
      <PocketCalls />
      <Aim />
      <mesh
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, 0.002, 0]}
        onPointerDown={(e) => {
          if (
            session.running ||
            session.cpuTurn ||
            session.progress.finished ||
            session.progress.breakChoice
          )
            return;
          if (
            pointer.current !== null &&
            pointer.current !== e.pointerId &&
            !e.isPrimary
          )
            return;
          pointer.current = e.pointerId;
          const cue = session.world.balls.find((b) => b.id === 0)!;
          grab.current = grabAim(
            cue,
            e.point,
            session.angle,
            session.turnSerial,
            session.directCue,
          );
          // Ball in hand lasts until the shot: touching the cue ball picks it up again.
          if (
            !session.placement &&
            Math.hypot(e.point.x - cue.x, e.point.z - cue.z) < R * 2.5
          )
            session.pickUpCue();
          placingGesture.current = session.placement;
          (
            e.target as unknown as { setPointerCapture?: (id: number) => void }
          )?.setPointerCapture?.(e.pointerId);
          interact(e);
        }}
        onPointerMove={(e) => {
          if (pointer.current === e.pointerId) interact(e);
        }}
        onPointerUp={(e) => {
          if (pointer.current !== e.pointerId) return;
          pointer.current = null;
          grab.current = null;
          if (placingGesture.current && session.placement && !session.cpuTurn) {
            // Commit the last valid location, including when released beyond the legal area.
            const cue = session.world.balls.find((b) => b.id === 0)!;
            session.placeCue(cue.x, cue.z);
          }
          placingGesture.current = false;
          (
            e.target as unknown as {
              releasePointerCapture?: (id: number) => void;
            }
          )?.releasePointerCapture?.(e.pointerId);
        }}
        onPointerCancel={(e) => {
          if (pointer.current !== e.pointerId) return;
          pointer.current = null;
          grab.current = null;
          placingGesture.current = false;
        }}
      >
        <planeGeometry args={[2 * H + 2.6, 2 * W + 2.6]} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} />
      </mesh>
    </>
  );
}
