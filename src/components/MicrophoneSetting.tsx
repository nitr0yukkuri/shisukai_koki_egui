/**
 * 設定画面のマイク（FR-27 / SC-03）。
 *
 * 使うマイクを選んで覚えさせ、その場で声が入るか試せるようにする。
 * 録音のたびに設定を読むので、ここで選べば練習にもそのまま効く。
 *
 * 一覧の名前は、一度マイクの使用が許可されるまで空で返る。
 * 名前が無いと選びようがないので、許可を取ってから読み直す。
 *
 * 見た目の指定はこのファイルの中に持たせてある。styles.css は他の人も触るため。
 */
import { useCallback, useEffect, useRef, useState } from "react";

import {
  audioConstraints,
  DEFAULT_MICROPHONE,
  listMicrophones,
  loadMicrophoneId,
  saveMicrophoneId,
  type Microphone,
} from "../app/microphone";
import { startMicMonitor, type MicMonitor } from "../audio/mic-monitor";
import { MicLevelMeter } from "./MicLevelMeter";

export function MicrophoneSetting({ notify }: { notify: (message: string) => void }) {
  const [devices, setDevices] = useState<readonly Microphone[]>([]);
  const [chosen, setChosen] = useState(DEFAULT_MICROPHONE);
  const [named, setNamed] = useState(false);
  const [testing, setTesting] = useState(false);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [error, setError] = useState("");
  // 入った音をそのままスピーカーへ返すか。ハウリングがあるので、既定では返さない。
  const [returning, setReturning] = useState(false);
  const streamRef = useRef<MediaStream | null>(null);
  const monitorRef = useRef<MicMonitor | null>(null);

  const refresh = useCallback(async () => {
    const found = await listMicrophones();
    setDevices(found);
    // 名前が1つでも取れていれば、許可は下りている。
    setNamed(found.some((device) => device.label !== "名前の取れないマイク"));
  }, []);

  useEffect(() => {
    void loadMicrophoneId().then(setChosen);
    void refresh();
    const onChange = () => void refresh();
    navigator.mediaDevices?.addEventListener?.("devicechange", onChange);
    return () => navigator.mediaDevices?.removeEventListener?.("devicechange", onChange);
  }, [refresh]);

  const stopMonitor = useCallback(() => {
    const running = monitorRef.current;
    monitorRef.current = null;
    if (running) void running.stop();
  }, []);

  const stopTest = useCallback(() => {
    stopMonitor();
    for (const track of streamRef.current?.getTracks() ?? []) track.stop();
    streamRef.current = null;
    setStream(null);
    setTesting(false);
  }, [stopMonitor]);

  // 画面を離れるときにマイクを離す。つけっぱなしにしない。
  useEffect(() => stopTest, [stopTest]);

  const openMicrophone = async (deviceId: string) => {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error("この端末ではマイクを利用できません。");
    }
    return navigator.mediaDevices.getUserMedia({ audio: audioConstraints(deviceId) });
  };

  /** 許可を取ると名前が取れるようになるので、取ってから読み直す。 */
  const loadNames = async () => {
    setError("");
    try {
      const temporary = await openMicrophone(DEFAULT_MICROPHONE);
      for (const track of temporary.getTracks()) track.stop();
      await refresh();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "マイクを確認できませんでした。");
    }
  };

  const choose = async (deviceId: string) => {
    setChosen(deviceId);
    const failure = await saveMicrophoneId(deviceId);
    if (failure) {
      setError(failure);
      return;
    }
    setError("");
    const label = deviceId === DEFAULT_MICROPHONE
      ? "端末の既定のマイク"
      : devices.find((device) => device.deviceId === deviceId)?.label ?? "選んだマイク";
    notify(`${label}を使います。`);
    // 試している最中なら、選び直したマイクで開き直す。
    if (testing) {
      stopTest();
      await startTest(deviceId);
    }
  };

  /** 入った音をスピーカーへ返しはじめる。返せなくてもテスト自体は続ける。 */
  const startMonitor = async (opened: MediaStream) => {
    stopMonitor();
    try {
      const monitor = await startMicMonitor(opened);
      // 返す準備をしている間にテストが止められていたら、すぐ畳む。
      if (streamRef.current !== opened) {
        void monitor.stop();
        return;
      }
      monitorRef.current = monitor;
    } catch (failure) {
      setReturning(false);
      setError(failure instanceof Error ? failure.message : "音を返せませんでした。");
    }
  };

  const toggleReturning = async (next: boolean) => {
    setReturning(next);
    if (!next) {
      stopMonitor();
      return;
    }
    const opened = streamRef.current;
    if (opened) await startMonitor(opened);
  };

  const startTest = async (deviceId = chosen) => {
    setError("");
    try {
      const opened = await openMicrophone(deviceId);
      streamRef.current = opened;
      setStream(opened);
      setTesting(true);
      if (returning) await startMonitor(opened);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "マイクを開けませんでした。");
    }
  };

    // .setting-controls は「入力欄 + 128pxのボタン」の2列組み。
    // ここは縦に積むので、列の指定ごと上書きする（でないと波形が128pxに押し込まれる）。
  return <div className="setting-controls" style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 10 }}>
    <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10 }}>
      <select
        className="device-select"
        aria-label="使うマイク"
        value={chosen}
        onChange={(event) => void choose(event.currentTarget.value)}
        style={{ minWidth: 0, flex: "1 1 200px" }}
      >
        <option value={DEFAULT_MICROPHONE}>端末の既定のマイク</option>
        {devices.map((device) => <option key={device.deviceId} value={device.deviceId}>{device.label}</option>)}
      </select>
      <button
        type="button"
        className="setting-button"
        onClick={() => void (testing ? stopTest() : startTest())}
      >{testing ? "テストを止める" : "入力をテスト"}</button>
    </div>

    {!named && <button type="button" className="setting-button" onClick={() => void loadNames()}>
      マイクの名前を読み込む
    </button>}

    {testing && <MicLevelMeter stream={stream} active={testing} paused={false} />}

    {testing && <label style={{ display: "flex", alignItems: "center", gap: 7, color: "#18392c", fontSize: 11, lineHeight: 1.5 }}>
      <input type="checkbox" checked={returning} onChange={(event) => void toggleReturning(event.currentTarget.checked)} />
      <span>入った音をスピーカーに返す{returning ? "（ヘッドホン推奨）" : ""}</span>
    </label>}

    {error !== "" && <p role="alert" style={{ margin: 0, color: "#8d3326", fontSize: 11, lineHeight: 1.6 }}>{error}</p>}

    {!named && error === "" && <p style={{ margin: 0, color: "var(--muted)", fontSize: 10, lineHeight: 1.6 }}>
      マイクの名前は、一度使用を許可するまで表示されません。
    </p>}
  </div>;
}
