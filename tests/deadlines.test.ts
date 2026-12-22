import { test } from "node:test";
import assert from "node:assert/strict";
import { scheduleDeadline } from "../mobile/src/app/deadline";
import { eventState, nextEventChange } from "../mobile/src/app/tournament";

test("a countdown fires once on time, cancels on navigation, and catches up after sleep", (t) => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 1000 });
  let fired = 0;
  const refresh = () => {
    fired++;
  };
  const deadline = scheduleDeadline(2000, refresh);
  t.mock.timers.tick(999);
  assert.equal(fired, 0);
  t.mock.timers.tick(1);
  assert.equal(fired, 1);
  deadline.check();
  assert.equal(fired, 1);
  const cancelled = scheduleDeadline(3000, refresh);
  cancelled.cancel();
  t.mock.timers.tick(1000);
  assert.equal(fired, 1);
  const suspended = scheduleDeadline(4000, refresh);
  t.mock.timers.setTime(5600);
  suspended.check();
  suspended.check();
  t.mock.timers.tick(2000);
  assert.equal(fired, 2);
  scheduleDeadline(3000, refresh);
  scheduleDeadline(NaN, refresh);
  assert.equal(fired, 3);
});
test("the next automatic transition opens and closes a published tournament", () => {
  const t = {
    id: "a",
    name: "Cup",
    subtitle: "",
    description: "",
    kind: "challenge",
    level: 1,
    reward: 0,
    currency: "coins",
    prize: "",
    rules: [],
    status: "open",
    startsAt: new Date(1000).toISOString(),
    endsAt: new Date(2000).toISOString(),
  };
  const events = [
    { ...t, status: "closed", startsAt: new Date(800).toISOString() },
    t,
  ];
  assert.equal(nextEventChange(events, 0), 1000);
  assert.equal(eventState(t, false, 1000), "Open");
  assert.equal(nextEventChange(events, 1000), 2000);
  assert.equal(eventState(t, true, 2000), "Closed");
  assert.equal(nextEventChange(events, 2000), Infinity);
});
