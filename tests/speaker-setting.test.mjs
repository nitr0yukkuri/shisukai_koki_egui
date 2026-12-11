import assert from "node:assert/strict";
import test from "node:test";

import { settingsKeySchema, settingsSetSchema } from "../src/shared/schemas.ts";
import { SETTINGS_KEYS, SETTINGS_KEY_LIST } from "../src/shared/settings-keys.ts";

test("使うスピーカーを settings に保存できる", () => {
  assert.equal(SETTINGS_KEYS.speakerDeviceId, "speaker.deviceId");
  assert.ok(SETTINGS_KEY_LIST.includes(SETTINGS_KEYS.speakerDeviceId));
  assert.equal(settingsKeySchema.safeParse({ key: SETTINGS_KEYS.speakerDeviceId }).success, true);

  const chosen = settingsSetSchema.safeParse({ key: SETTINGS_KEYS.speakerDeviceId, value: "device-1" });
  assert.equal(chosen.success, true);

  // 既定にまかせるときは空文字。マイク側と揃えてある。
  const fallback = settingsSetSchema.safeParse({ key: SETTINGS_KEYS.speakerDeviceId, value: "" });
  assert.equal(fallback.success, true);
});

test("スピーカーの値は長すぎる文字列や別の型を受けつけない", () => {
  const tooLong = settingsSetSchema.safeParse({ key: SETTINGS_KEYS.speakerDeviceId, value: "x".repeat(513) });
  assert.equal(tooLong.success, false);

  const wrongType = settingsSetSchema.safeParse({ key: SETTINGS_KEYS.speakerDeviceId, value: 1 });
  assert.equal(wrongType.success, false);
});

test("知らないキーは通さない", () => {
  assert.equal(settingsKeySchema.safeParse({ key: "speaker.volume" }).success, false);
  assert.equal(settingsSetSchema.safeParse({ key: "speaker.volume", value: "1" }).success, false);
});
