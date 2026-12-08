import assert from "node:assert/strict";
import test from "node:test";
import { moveRoute, pushRoute } from "../src/app/navigation.ts";

const initial = () => ({ entries: [{ screen: "home" }], position: 0 });

test("back and forward respect history bounds and a new route replaces the forward branch", () => {
  const home = initial();
  assert.strictEqual(moveRoute(home, -1), home);
  const history = pushRoute(pushRoute(home, "solo"), "history");
  assert.strictEqual(moveRoute(history, 1), history);
  assert.deepEqual(moveRoute(moveRoute(history, -1), 1), history);
  const settings = pushRoute(moveRoute(history, -1), "settings");
  assert.deepEqual(settings.entries.map((route) => route.screen), ["home", "solo", "settings"]);
  assert.equal(settings.position, 2);
});

test("振り返りは見ていた練習を覚えている", () => {
  const original = pushRoute(initial(), "report", 42);
  // 別の画面へ行って戻っても、同じ練習を指したまま。
  const restored = moveRoute(pushRoute(original, "settings"), -1);
  assert.deepEqual(restored.entries[restored.position], { screen: "report", report: { sessionId: 42 } });
  assert.equal(original.entries[1].report.sessionId, 42);
});

test("別の練習を開くと、振り返りが積み重なる", () => {
  const first = pushRoute(initial(), "report", 1);
  const second = pushRoute(first, "report", 2);
  assert.deepEqual(second.entries.map((route) => route.report?.sessionId), [undefined, 1, 2]);
  assert.equal(second.position, 2);
});

test("partner navigation preserves the question source and its existing default", () => {
  const partner = pushRoute(initial(), "partner", undefined, "partner");
  assert.equal(partner.entries[1].questionSource, "partner");
  assert.strictEqual(pushRoute(partner, "partner", undefined, "app"), partner);
  assert.equal(pushRoute(initial(), "partner").entries[1].questionSource, "app");
});

test("同じ画面の重複と、練習を指していない振り返りは無視する", () => {
  const home = initial();
  assert.strictEqual(pushRoute(home, "home"), home);
  // どの練習かが分からない振り返りには進まない。
  assert.strictEqual(pushRoute(home, "report"), home);
});
