/**
 * 設定画面のスピーカー（FR-27 / SC-03）。
 *
 * 出力先を選んで覚えさせ、その場で音が出るか試せるようにする。
 * 選ぶだけでは合っているか分からないので、テスト再生と必ず対にする。
 *
 * 一覧の名前は、一度音声の使用が許可されるまで空で返る。
 * 名前が無いと選びようがないので、許可を取ってから読み直す。
 *
 * 見た目の指定はこのファイルの中に持たせてある。styles.css は他の人も触るため。
 */
import { useCallback, useEffect, useRef, useState } from "react";

import {
  DEFAULT_SPEAKER,
  listSpeakers,
  loadSpeakerId,
  playTestTone,
  saveSpeakerId,
  UNNAMED_SPEAKER,
  type Speaker,
} from "../app/speaker";

export function SpeakerSetting({ notify }: { notify: (message: string) => void }) {
  const [devices, setDevices] = useState<readonly Speaker[]>([]);
  const [chosen, setChosen] = useState(DEFAULT_SPEAKER);
  const [named, setNamed] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [error, setError] = useState("");
  const aliveRef = useRef(true);

  const refresh = useCallback(async () => {
    const found = await listSpeakers();
    if (!aliveRef.current) return;
    setDevices(found);
    // 名前が1つでも取れていれば、許可は下りている。
    setNamed(found.some((device) => device.label !== UNNAMED_SPEAKER));
  }, []);

  useEffect(() => {
    aliveRef.current = true;
    void loadSpeakerId().then((saved) => {
      if (aliveRef.current) setChosen(saved);
    });
    void refresh();
    const onChange = () => void refresh();
    navigator.mediaDevices?.addEventListener?.("devicechange", onChange);
    return () => {
      aliveRef.current = false;
      navigator.mediaDevices?.removeEventListener?.("devicechange", onChange);
    };
  }, [refresh]);

  /** 許可を取ると名前が取れるようになるので、取ってから読み直す。 */
  const loadNames = async () => {
    setError("");
    if (!navigator.mediaDevices?.getUserMedia) {
      setError("この端末では音声デバイスを確認できません。");
      return;
    }
    try {
      const temporary = await navigator.mediaDevices.getUserMedia({ audio: true });
      for (const track of temporary.getTracks()) track.stop();
      await refresh();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "音声デバイスを確認できませんでした。");
    }
  };

  const choose = async (deviceId: string) => {
    setChosen(deviceId);
    const failure = await saveSpeakerId(deviceId);
    if (failure) {
      setError(failure);
      return;
    }
    setError("");
    const label = deviceId === DEFAULT_SPEAKER
      ? "端末の既定のスピーカー"
      : devices.find((device) => device.deviceId === deviceId)?.label ?? "選んだスピーカー";
    notify(`${label}を使います。`);
  };

  const test = async () => {
    setError("");
    setPlaying(true);
    try {
      await playTestTone(chosen);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "音を鳴らせませんでした。");
    } finally {
      if (aliveRef.current) setPlaying(false);
    }
  };

  // .setting-controls は「入力欄 + 128pxのボタン」の2列組み。
  // ここは説明文も下に積むので、列の指定ごと上書きする。
  return <div className="setting-controls" style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 10 }}>
    <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10 }}>
      <select
        className="device-select"
        aria-label="使うスピーカー"
        value={chosen}
        onChange={(event) => void choose(event.currentTarget.value)}
        style={{ minWidth: 0, flex: "1 1 200px" }}
      >
        <option value={DEFAULT_SPEAKER}>端末の既定のスピーカー</option>
        {devices.map((device) => <option key={device.deviceId} value={device.deviceId}>{device.label}</option>)}
      </select>
      <button
        type="button"
        className="setting-button"
        disabled={playing}
        onClick={() => void test()}
      >{playing ? "再生中…" : "テスト再生"}</button>
    </div>

    {!named && <button type="button" className="setting-button" onClick={() => void loadNames()}>
      スピーカーの名前を読み込む
    </button>}

    {error !== "" && <p role="alert" style={{ margin: 0, color: "#8d3326", fontSize: 11, lineHeight: 1.6 }}>{error}</p>}

    {!named && error === "" && <p style={{ margin: 0, color: "var(--muted)", fontSize: 10, lineHeight: 1.6 }}>
      スピーカーの名前は、一度音声の使用を許可するまで表示されません。
    </p>}
  </div>;
}
