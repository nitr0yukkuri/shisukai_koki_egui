import assert from "node:assert/strict";
import test from "node:test";
import { setPracticeCleanup, waitForPracticeCleanup } from "../src/app/practice-lifecycle.ts";

test("履歴取得は練習の終了処理を待てる", async () => {
  let finish;
  const cleanup = new Promise((resolve) => { finish = resolve; });
  setPracticeCleanup(cleanup);
  let completed = false;
  const waiting = waitForPracticeCleanup().then(() => { completed = true; });
  await Promise.resolve();
  assert.equal(completed, false);
  finish();
  await waiting;
  assert.equal(completed, true);
});
