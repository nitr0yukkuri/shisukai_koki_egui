/**
 * 使うマイクの選択（FR-27 / SC-03）。
 *
 * 選んだマイクは処理側の settings 表に入れる(キーは settings-keys.ts)。
 * 端末をまたいで持ち回るものではないので、画面側では持たない。
 *
 * 一覧は navigator.mediaDevices.enumerateDevices() で取る。
 * 許可を取る前は名前が空で返るので、名前を出したいときは先に許可を取る。
 */
import type { JobuhanBridge } from "../shared/bridge";
import { SETTINGS_KEYS } from "../shared/settings-keys";

export type Microphone = {
  deviceId: string;
  label: string;
};

/** 「端末の既定にまかせる」を表す値。settings には空文字で入れる。 */
export const DEFAULT_MICROPHONE = "";

function bridge(): JobuhanBridge | null {
  return (window as Window & { jobuhan?: JobuhanBridge }).jobuhan ?? null;
}

/** 保存されているマイク。選んでいなければ空文字。 */
export async function loadMicrophoneId(): Promise<string> {
  const api = bridge();
  if (!api) return DEFAULT_MICROPHONE;
  const result = await api.settings.get(SETTINGS_KEYS.microphoneDeviceId);
  if (!result.ok || typeof result.data !== "string") return DEFAULT_MICROPHONE;
  return result.data;
}

/** 選んだマイクを覚える。失敗したら理由を返す。 */
export async function saveMicrophoneId(deviceId: string): Promise<string | null> {
  const api = bridge();
  if (!api) return "処理側に繋がっていません。";
  const result = await api.settings.set(SETTINGS_KEYS.microphoneDeviceId, deviceId);
  return result.ok ? null : result.error.message;
}

/**
 * 使えるマイクの一覧。
 * 名前が空のときは、まだ許可が下りていないか、取り外された端末。
 */
export async function listMicrophones(): Promise<Microphone[]> {
  if (!navigator.mediaDevices?.enumerateDevices) return [];
  const devices = await navigator.mediaDevices.enumerateDevices();
  return devices
    .filter((device) => device.kind === "audioinput" && device.deviceId !== "")
    // 既定の口は実体と重複して出るので、名前だけ分かりやすくしてそのまま残す。
    .map((device) => ({
      deviceId: device.deviceId,
      label: device.label !== "" ? device.label : "名前の取れないマイク",
    }));
}

/**
 * 録音に渡す条件。
 * 選んだマイクが抜かれていると exact は失敗するので、呼ぶ側で外して試し直す。
 */
export function audioConstraints(deviceId: string): MediaTrackConstraints {
  const base: MediaTrackConstraints = {
    echoCancellation: true,
    noiseSuppression: true,
    autoGainControl: true,
  };
  return deviceId === DEFAULT_MICROPHONE ? base : { ...base, deviceId: { exact: deviceId } };
}
