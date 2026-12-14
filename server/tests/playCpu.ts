import { Session, seededRandom } from "../../mobile/src/game/session";
import {
  planCpuShot,
  cpuPlacement,
  planPlacement,
} from "../../mobile/src/game/cpu";
import { localWinner } from "../../mobile/src/game/localMatch";
import { randomUUID } from "node:crypto";
/**
 * Play a whole CPU match the way a device would: the player is driven by the planner at
 * near-perfect skill, the rival by the match seed. Returns the action record a client sends.
 * `placement` is the rack's ball-in-hand placement (Session.botPlacement); `foulFirst` makes
 * the player's first shot after the break hit nothing, handing the rival ball in hand.
 */
export function playCpuMatch(
  opponent: any,
  seed: number,
  rules = 0,
  placement = 0,
  foulFirst = false,
) {
  const s = new Session();
  s.cpu = opponent;
  s.matchRules = true;
  s.rules = rules;
  s.rng = seededRandom(seed);
  s.now = () => 0;
  s.botPlacement = placement;
  s.reset("break");
  // How often the rival placed ball in hand for a pot (the new placement found a spot).
  let placedByPlan = 0;
  const settle = () => {
    let n = 0;
    while ((s.running || s.cpuTurn) && n++ < 20000) {
      const held = s.cpuTurn && s.placement;
      const found =
        held &&
        !!planPlacement(
          s.world.balls,
          s.progress,
          s.headStringPlacement,
          opponent.skill,
          () => 0.5,
        );
      s.update(0.1);
      if (placement && found && !s.placement) placedByPlan++;
    }
  };
  s.angle = 0.007;
  s.power = 0.9;
  s.shoot();
  settle();
  for (let turn = 0; turn < 80 && !s.progress.finished; turn++) {
    if (s.placement) {
      const pos = cpuPlacement(s.world.balls, s.headStringPlacement);
      if (!pos || !s.placeCue(pos.x, pos.z)) break;
    }
    if (foulFirst && turn === 0 && s.progress.turn === 0) {
      // Straight into the nearest cushion, away from every ball: no ball hit is a foul.
      Object.assign(s, { angle: Math.PI, power: 0.12, side: 0, top: 0 });
      s.shoot();
      settle();
      continue;
    }
    const shot = planCpuShot(s.world.balls, s.progress, 0.98, false, () => 0.5);
    Object.assign(s, shot);
    s.shoot();
    settle();
  }
  return {
    actions: s.actions,
    finished: s.progress.finished,
    winner: localWinner(s.progress),
    placedByPlan,
  };
}
type Call = (
  path: string,
  method?: string,
  body?: unknown,
) => Promise<{ status: number; body: any }>;
/** Play CPU racks at the Lagos table until the referee verifies a win; returns that finish. The
 * seeds are the server's, so the planner loses a rack now and then: ten tries keep CI from flaking. */
export async function winVerifiedRack(call: Call) {
  for (let i = 0; i < 10; i++) {
    const started = await call("/local-matches/start", "POST", {
      venueId: "heritage",
      requestId: randomUUID(),
      mode: "cpu",
    });
    if (started.status !== 201) break;
    const played = playCpuMatch(
      started.body.match.opponent,
      started.body.match.seed,
    );
    const finished = await call(
      `/local-matches/${started.body.match.id}/finish`,
      "POST",
      {
        outcome: played.winner === 0 ? "won" : "lost",
        actions: played.actions,
      },
    );
    if (finished.body?.verified) return finished;
  }
  throw new Error("the planner could not beat the rival in ten racks");
}
