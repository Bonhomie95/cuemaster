// Plays the human seat with the CPU planner at full skill, aiming the way a player would:
// a beat, a smooth turn of the aim line onto the shot, a called pocket where the table asks, then the shot.
// Timing runs on performance.now(), so it follows the recording clock warp.
(() => {
  const s = globalThis.__cm,
    P = globalThis.__cmPlan;
  if (globalThis.__auto) clearInterval(globalThis.__auto);
  let plan = null,
    t = 0,
    serial = -1,
    last = performance.now();
  globalThis.__autoLog = [];
  globalThis.__autoErr = null;
  globalThis.__auto = setInterval(() => {
    try {
      const now = performance.now(),
        dt = Math.min(0.2, (now - last) / 1000);
      last = now;
      if (globalThis.__autoPause) return;
      const p = s.progress;
      if (
        !s.cpu ||
        p.finished ||
        s.running ||
        s.cpuTurn ||
        s.replaying ||
        p.breakChoice
      ) {
        plan = null;
        t = 0;
        return;
      }
      if (s.turnSerial !== serial) {
        serial = s.turnSerial;
        plan = null;
        t = 0;
      }
      t += dt;
      if (t < (globalThis.__autoBeat ?? 0.9)) return;
      if (s.placement) {
        const pos = P.cpuPlacement(s.world.balls, s.headStringPlacement);
        if (pos) s.placeCue(pos.x, pos.z);
        t = 0.3;
        return;
      }
      if (!plan) {
        plan = P.planCpuShot(
          s.world.balls,
          p,
          globalThis.__autoSkill ?? 1,
          s.shots === 0,
          Math.random,
          "steady",
        );
        s.side = plan.side;
        s.top = plan.top;
        globalThis.__autoLog.push({ shot: s.shots, plan });
      }
      const needs = s.calledPocket !== null;
      if (needs && plan.pocket != null && s.pocket !== plan.pocket && t > 1.5)
        s.callPocket(plan.pocket);
      const d = Math.atan2(
        Math.sin(plan.angle - s.angle),
        Math.cos(plan.angle - s.angle),
      );
      s.angle += d * Math.min(1, dt * 3.2);
      // The last moments draw the cue back, as a player pulling the power down would.
      const aimFor = globalThis.__autoAim ?? 2.8,
        pull = Math.min(1, Math.max(0, (t - (aimFor - 0.65)) / 0.45));
      s.power = plan.power * 0.9 * pull * pull * (3 - 2 * pull);
      s.notify();
      if (t > aimFor) {
        s.angle = plan.angle;
        s.power = plan.power;
        s.side = plan.side;
        s.top = plan.top;
        const call = needs && plan.pocket != null ? plan.pocket : undefined;
        plan = null;
        t = 0;
        s.shoot(call);
      }
    } catch (e) {
      globalThis.__autoErr = String((e && e.stack) || e);
    }
  }, 30);
  return "armed";
})();
