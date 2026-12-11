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
// 拡張子を付けてあるのは、node --test から直接読めるようにするため(テスト音の検査に使う)。
import { SETTINGS_KEYS } from "../shared/settings-keys.ts";

export type Speaker = {
  deviceId: string;
  label: string;
};

/** 「端末の既定にまかせる」を表す値。settings には空文字で入れる。 */
export const DEFAULT_SPEAKER = "";

/** 名前が取れなかったスピーカーの表示名。許可が下りているかの判定にも使う。 */
export const UNNAMED_SPEAKER = "名前の取れないスピーカー";

export type ToneNote = {
  /** 鳴り始め(秒)。テスト音の先頭からの相対。 */
  at: number;
  /** 鳴っている長さ(秒)。 */
  length: number;
  /** 高さ(Hz)。 */
  hertz: number;
  /** 大きさ(0〜1)。 */
  gain: number;
};

/**
 * テスト音の組み立て。ド→ミ→ソと上がる3音にしてある。
 *
 * 1音だと通知音や環境音と紛らわしく、「鳴ったか分からない」と言われやすい。
 * 上がっていく3音は作り物の音だと分かりやすく、最後を長めに残すと
 * 聞き逃しにくい。高さは小さなスピーカーでも痩せない 500〜800Hz に寄せた。
 */
export const TEST_TONE_NOTES: readonly ToneNote[] = [
  { at: 0, length: 0.22, hertz: 523.25, gain: 0.22 },
  { at: 0.16, length: 0.22, hertz: 659.25, gain: 0.22 },
  { at: 0.32, length: 0.52, hertz: 783.99, gain: 0.26 },
];

/** 重ねる倍音(1オクターブ上)の量。正弦波だけだと細く聞こえるため。 */
export const TEST_TONE_OVERTONE = 0.35;

/** 鳴り始めるまでの間。組み立てが間に合わず頭が欠けないよう、少し先に置く。 */
export const TEST_TONE_LEAD_IN = 0.06;

/** 音の立ち上がり。0から一気に出すと「プツッ」と鳴るため。 */
export const TEST_TONE_ATTACK = 0.02;

const TEST_TONE_END = Math.max(...TEST_TONE_NOTES.map((note) => note.at + note.length));

/** テスト音の長さ。鳴り終わるまでボタンを押せなくするのに使う。 */
export const TEST_TONE_MS = Math.round((TEST_TONE_LEAD_IN + TEST_TONE_END + 0.1) * 1000);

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

/** TEST_TONE_NOTES のとおりに鳴らす。出入りをなだらかにして、耳障りにしない。 */
function scheduleChime(context: AudioContext): void {
  const base = context.currentTime + TEST_TONE_LEAD_IN;

  for (const note of TEST_TONE_NOTES) {
    const at = base + note.at;
    const end = at + note.length;

    const envelope = context.createGain();
    envelope.gain.setValueAtTime(0, at);
    envelope.gain.linearRampToValueAtTime(note.gain, at + TEST_TONE_ATTACK);
    envelope.gain.linearRampToValueAtTime(0, end);
    envelope.connect(context.destination);

    addVoice(context, envelope, note.hertz, 1, at, end);
    addVoice(context, envelope, note.hertz * 2, TEST_TONE_OVERTONE, at, end);
  }
}

/** 1本の正弦波。基音と倍音で同じものを使う。 */
function addVoice(
  context: AudioContext,
  target: GainNode,
  hertz: number,
  level: number,
  at: number,
  end: number,
): void {
  const gain = context.createGain();
  gain.gain.setValueAtTime(level, at);
  gain.connect(target);

  const oscillator = context.createOscillator();
  oscillator.type = "sine";
  oscillator.frequency.setValueAtTime(hertz, at);
  oscillator.connect(gain);
  oscillator.start(at);
  oscillator.stop(end);
}
