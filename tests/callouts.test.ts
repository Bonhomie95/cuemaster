import test from "node:test";
import assert from "node:assert/strict";
import { newCallouts } from "../mobile/src/app/callouts";

test("Call-outs come up once, in order, and an old event stays quiet", () => {
  const seen: string[] = [];
  const at = (stamp: number, breaker: string) => [
    { text: "BALL IN HAND", stamp },
    { text: breaker },
  ];
  assert.deepEqual(newCallouts(at(0, "ELENA BREAKS"), seen, 9000), [1]);
  assert.deepEqual(newCallouts(at(0, "ELENA BREAKS"), seen, 9100), []);
  // The rival's clock runs out on the break: both are due, so the table must show them in turn.
  assert.deepEqual(newCallouts(at(9200, "YOU BREAK"), seen, 9201), [0, 1]);
  assert.deepEqual(newCallouts(at(9200, ""), seen, 9900), []);
  // Seen for the first time long after it happened (a rack reopened): nothing to say.
  assert.deepEqual(newCallouts(at(9200, ""), [], 20000), []);
});
