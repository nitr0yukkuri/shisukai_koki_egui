/**
 * マイクに入った音をそのままスピーカーへ返す（モニター）。
 *
 * 波形だけでは「波が動いた＝自分の声か」までは分からない。
 * 返して聞けば、入っているのが自分の声か、別のマイクを拾っているかが
 * すぐ分かる。設定のマイクとスピーカーを両方まとめて確かめられる。
 *
 * 出力先は設定で選んだスピーカーに合わせる(FR-27)。
 * 既定のままなら setSinkId を呼ばない。呼ばなければ端末の既定に出る。
 *
 * ハウリングについて:
 *   スピーカーで鳴らすと、返した音をマイクが拾い直して鳴き続けることがある。
 *   録音の条件に echoCancellation を入れてあるので普通は止まるが、
 *   音量が大きいと追いつかない。鳴き出したらすぐ黙らせられるよう、
 *   止める操作(ミュート)は音の通り道を畳まず、音量だけを落とす。
 */
import { DEFAULT_SPEAKER, loadSpeakerId } from "../app/speaker.ts";

/** 返すときの音量。原音のままだと回り込みやすいので少し絞る。 */
export const MONITOR_GAIN = 0.8;

/** 音量を切り替えるときの時間。瞬時に動かすと「プツッ」と鳴る。 */
export const MONITOR_FADE = 0.02;

export type MicMonitor = {
  /** 返すのを一時的に黙らせる。通り道はそのまま残すので、すぐ戻せる。 */
  setMuted: (muted: boolean) => void;
  /** 返すのをやめて、音の通り道を片付ける。 */
  stop: () => Promise<void>;
};

type SinkCapable = { setSinkId?: (deviceId: string) => Promise<void> };

/**
 * 受け取った録音の流れを、そのままスピーカーへ繋ぐ。
 * 呼んだ側は、テストを止めるときに stop() を必ず呼ぶ。
 */
export async function startMicMonitor(stream: MediaStream, muted = false): Promise<MicMonitor> {
  const Constructor = window.AudioContext;
  if (!Constructor) throw new Error("この端末では音を返せません。");

  const context = new Constructor();
  let source: MediaStreamAudioSourceNode | undefined;
  let gain: GainNode | undefined;

  const setMuted = (muted: boolean) => {
    if (!gain || context.state === "closed") return;
    const level = muted ? 0 : MONITOR_GAIN;
    // 今の値から始めないと、前の指示が残っていて飛ぶ。
    gain.gain.cancelScheduledValues(context.currentTime);
    gain.gain.setValueAtTime(gain.gain.value, context.currentTime);
    gain.gain.linearRampToValueAtTime(level, context.currentTime + MONITOR_FADE);
  };

  const stop = async () => {
    source?.disconnect();
    gain?.disconnect();
    if (context.state !== "closed") await context.close();
  };

  try {
    const speaker = await loadSpeakerId();
    if (speaker !== DEFAULT_SPEAKER) {
      const sink = context as AudioContext & SinkCapable;
      // 出力先を選べない端末でも、既定に出して返すほうを優先する。
      if (typeof sink.setSinkId === "function") await sink.setSinkId(speaker);
    }
    await context.resume();

    source = context.createMediaStreamSource(stream);
    gain = context.createGain();
    gain.gain.value = muted ? 0 : MONITOR_GAIN;
    source.connect(gain);
    gain.connect(context.destination);
  } catch (failure) {
    await stop();
    throw failure;
  }

  return { setMuted, stop };
}
