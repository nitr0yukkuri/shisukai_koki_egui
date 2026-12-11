import assert from "node:assert/strict";
import test from "node:test";

import { settingsKeySchema, settingsSetSchema } from "../src/shared/schemas.ts";
import { SETTINGS_KEYS, SETTINGS_KEY_LIST } from "../src/shared/settings-keys.ts";
import {
  TEST_TONE_ATTACK,
  TEST_TONE_LEAD_IN,
  TEST_TONE_MS,
  TEST_TONE_NOTES,
  TEST_TONE_OVERTONE,
} from "../src/app/speaker.ts";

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

test("テスト音は3音が順に上がり、最後が長く残る", () => {
  assert.equal(TEST_TONE_NOTES.length, 3);

  const hertz = TEST_TONE_NOTES.map((note) => note.hertz);
  const rising = hertz.every((value, index) => index === 0 || value > hertz[index - 1]);
  assert.ok(rising, `音が上がっていない: ${hertz.join(" / ")}`);

  // 小さなスピーカーでも痩せない範囲に収める。
  for (const value of hertz) {
    assert.ok(value >= 400 && value <= 1200, `${value}Hz は聞き取りにくい範囲`);
  }

  const last = TEST_TONE_NOTES[TEST_TONE_NOTES.length - 1];
  for (const note of TEST_TONE_NOTES.slice(0, -1)) {
    assert.ok(last.length > note.length, "最後の音が長く残っていない");
  }

  // 音が重なっていると、どこで切り替わったか分からなくなる。
  for (const [index, note] of TEST_TONE_NOTES.entries()) {
    const next = TEST_TONE_NOTES[index + 1];
    if (next) assert.ok(next.at > note.at, "鳴り始めの順番が狂っている");
  }
});

test("テスト音は歪まず、鳴り終わるまでの長さが足りている", () => {
  // 同時に鳴る山が重なっても 1.0 を超えないこと(超えると割れる)。
  const loudest = Math.max(...TEST_TONE_NOTES.map((note) => note.gain * (1 + TEST_TONE_OVERTONE)));
  assert.ok(loudest <= 1, `最大振幅 ${loudest.toFixed(3)} が 1 を超えている`);

  // 立ち上がりが音の長さを食い潰していないこと。
  for (const note of TEST_TONE_NOTES) {
    assert.ok(note.length > TEST_TONE_ATTACK * 2, "立ち上がりに対して音が短すぎる");
  }

  // ボタンを戻す時刻が、鳴り終わりより後であること。
  const end = Math.max(...TEST_TONE_NOTES.map((note) => note.at + note.length));
  assert.ok(TEST_TONE_MS >= (TEST_TONE_LEAD_IN + end) * 1000, "鳴り終わる前にボタンが戻る");
});

test("知らないキーは通さない", () => {
  assert.equal(settingsKeySchema.safeParse({ key: "speaker.volume" }).success, false);
  assert.equal(settingsSetSchema.safeParse({ key: "speaker.volume", value: "1" }).success, false);
});
