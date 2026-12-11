/**
 * 使うスピーカーの選択とテスト再生（FR-27 / SC-03）。
 *
 * 選んだスピーカーは処理側の settings 表に入れる(キーは settings-keys.ts)。
 * マイク側(microphone.ts)と同じ形にしてある。
 *
 * 一覧は navigator.mediaDevices.enumerateDevices() で取る。
 * 名前は音声の使用を許可するまで空で返るので、名前を出したいときは先に許可を取る。
 *
 * 出力先の指定は AudioContext.setSinkId() を使う。既定のままなら呼ばない
 * (呼ばなければ端末の既定に出るため、許可も要らない)。
 */
import type { JobuhanBridge } from "../shared/bridge";
import { SETTINGS_KEYS } from "../shared/settings-keys";

export type Speaker = {
  deviceId: string;
  label: string;
};

/** 「端末の既定にまかせる」を表す値。settings には空文字で入れる。 */
export const DEFAULT_SPEAKER = "";

/** 名前が取れなかったスピーカーの表示名。許可が下りているかの判定にも使う。 */
export const UNNAMED_SPEAKER = "名前の取れないスピーカー";

/** テスト音の長さ。鳴り終わるまでボタンを押せなくするのに使う。 */
export const TEST_TONE_MS = 800;

type SinkCapable = { setSinkId?: (deviceId: string) => Promise<void> };

function bridge(): JobuhanBridge | null {
  return (window as Window & { jobuhan?: JobuhanBridge }).jobuhan ?? null;
}

/** 保存されているスピーカー。選んでいなければ空文字。 */
export async function loadSpeakerId(): Promise<string> {
  const api = bridge();
  if (!api) return DEFAULT_SPEAKER;
  const result = await api.settings.get(SETTINGS_KEYS.speakerDeviceId);
  if (!result.ok || typeof result.data !== "string") return DEFAULT_SPEAKER;
  return result.data;
}

/** 選んだスピーカーを覚える。失敗したら理由を返す。 */
export async function saveSpeakerId(deviceId: string): Promise<string | null> {
  const api = bridge();
  if (!api) return "処理側に繋がっていません。";
  const result = await api.settings.set(SETTINGS_KEYS.speakerDeviceId, deviceId);
  return result.ok ? null : result.error.message;
}

/**
 * 使えるスピーカーの一覧。
 * 名前が空のときは、まだ許可が下りていないか、取り外された端末。
 */
export async function listSpeakers(): Promise<Speaker[]> {
  if (!navigator.mediaDevices?.enumerateDevices) return [];
  const devices = await navigator.mediaDevices.enumerateDevices();
  return devices
    .filter((device) => device.kind === "audiooutput" && device.deviceId !== "")
    .map((device) => ({
      deviceId: device.deviceId,
      label: device.label !== "" ? device.label : UNNAMED_SPEAKER,
    }));
}

/**
 * 選んだスピーカーで短いチャイムを鳴らす。
 * 鳴り終わるまで待ってから返るので、呼ぶ側は待っている間ボタンを止められる。
 */
export async function playTestTone(deviceId: string): Promise<void> {
  const Constructor = window.AudioContext;
  if (!Constructor) throw new Error("この端末では音を鳴らせません。");

  const context = new Constructor();
  try {
    if (deviceId !== DEFAULT_SPEAKER) {
      const sink = context as AudioContext & SinkCapable;
      if (typeof sink.setSinkId !== "function") {
        throw new Error("この端末では出力先を選べません。");
      }
      await sink.setSinkId(deviceId);
    }
    await context.resume();
    scheduleChime(context);
    await new Promise((resolve) => setTimeout(resolve, TEST_TONE_MS));
  } finally {
    await context.close();
  }
}

/** 2音のチャイム。急に鳴って驚かせないよう、音の出入りをなだらかにする。 */
function scheduleChime(context: AudioContext): void {
  const start = context.currentTime + 0.05;
  const notes = [660, 880];
  const length = 0.32;
  const peak = 0.18;

  for (const [index, hertz] of notes.entries()) {
    const at = start + index * 0.3;
    const envelope = context.createGain();
    envelope.gain.setValueAtTime(0, at);
    envelope.gain.linearRampToValueAtTime(peak, at + 0.03);
    envelope.gain.linearRampToValueAtTime(0, at + length);
    envelope.connect(context.destination);

    const oscillator = context.createOscillator();
    oscillator.type = "sine";
    oscillator.frequency.setValueAtTime(hertz, at);
    oscillator.connect(envelope);
    oscillator.start(at);
    oscillator.stop(at + length);
  }
}
