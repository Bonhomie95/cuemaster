// @env APP_STORE_URL=https://apps.apple.com/app/id6833168163
import { test } from "node:test";
import assert from "node:assert/strict";
const base = process.env.TEST_API_URL || "http://127.0.0.1:4000";
const visit = (ua: string) =>
  fetch(base + "/play", { headers: { "user-agent": ua }, redirect: "manual" });

test("the shared /play link sends each phone to its own store and shows both buttons elsewhere", async () => {
  const android = await visit(
    "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36",
  );
  assert.equal(android.status, 302);
  assert.equal(
    android.headers.get("location"),
    "https://play.google.com/store/apps/details?id=com.bonhomie.cuemaster",
  );
  const iphone = await visit(
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 Version/18.2 Mobile/15E148 Safari/604.1",
  );
  assert.equal(iphone.status, 302);
  assert.equal(
    iphone.headers.get("location"),
    "https://apps.apple.com/app/id6833168163",
  );
  const desktop = await visit(
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.2 Safari/605.1.15",
  );
  assert.equal(desktop.status, 200);
  const html = await desktop.text();
  assert.match(html, /14 cities, online and with friends/);
  assert.match(html, /Get it on Google Play/);
  assert.match(html, /Download on the App Store/);
});
