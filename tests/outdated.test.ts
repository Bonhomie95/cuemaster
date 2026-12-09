import { test } from "node:test";
import assert from "node:assert/strict";
import { tooOld } from "../mobile/src/app/outdated";

test("only a build below a set minimum is sent to the store", () => {
  assert.equal(tooOld(16, "15"), true);
  assert.equal(tooOld(16, "16"), false);
  assert.equal(tooOld(16, "100"), false); // numbers, not text: "100" < "16" as strings
  assert.equal(tooOld(0, "15"), false); // no minimum set
  assert.equal(tooOld(undefined, "15"), false); // a server from before the setting
  assert.equal(tooOld(16, null), false); // web has no build number
  assert.equal(tooOld(16, "1.0.1"), false); // not a plain build number
});
