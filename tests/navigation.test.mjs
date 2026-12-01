import assert from "node:assert/strict";
import test from "node:test";
import { moveRoute, pushRoute, updateReportTab } from "../src/app/navigation.ts";

const initial = () => ({ entries: [{ screen: "home" }], position: 0 });
const entry = {
  id: 1, date: "date", mode: "solo", partner: "一人練習", initial: "AI",
  question: "question", answer: "answer", score: 78,
};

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

test("report history retains its entry and tab without mutating earlier state", () => {
  const original = pushRoute(initial(), "report", entry);
  const report = updateReportTab(original, "transcript");
  const restored = moveRoute(pushRoute(report, "settings"), -1);
  assert.deepEqual(restored.entries[restored.position], { screen: "report", report: { entry, tab: "transcript" } });
  assert.equal(original.entries[1].report.tab, "points");
});

test("partner navigation preserves the question source and its existing default", () => {
  const partner = pushRoute(initial(), "partner", undefined, "partner");
  assert.equal(partner.entries[1].questionSource, "partner");
  assert.strictEqual(pushRoute(partner, "partner", undefined, "app"), partner);
  assert.equal(pushRoute(initial(), "partner").entries[1].questionSource, "app");
});

test("duplicate and incomplete report routes leave navigation unchanged", () => {
  const home = initial();
  assert.strictEqual(pushRoute(home, "home"), home);
  assert.strictEqual(pushRoute(home, "report"), home);
  assert.strictEqual(updateReportTab(home, "hints"), home);
});
