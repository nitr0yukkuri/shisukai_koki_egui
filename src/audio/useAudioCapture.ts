import { useCallback, useEffect, useRef, useState } from "react";

import { audioConstraints, DEFAULT_MICROPHONE, loadMicrophoneId } from "../app/microphone";

type RecordingTarget = { sessionId: number; turnId: number };

/** getUserMedia の失敗を、画面に出せる文にする。 */
function describeMediaError(error: unknown): Error {
  const name = error instanceof DOMException ? error.name : "";
  if (name === "NotAllowedError" || name === "SecurityError") {
    return new Error("カメラとマイクの使用が許可されていません。端末の設定を確認してください。", { cause: error });
  }
  if (name === "NotFoundError" || name === "DevicesNotFoundError") {
    return new Error("利用できるマイクまたはカメラが見つかりません。", { cause: error });
  }
  return new Error("カメラとマイクを起動できませんでした。デバイスの接続を確認してください。", { cause: error });
}

function preferredAudioType(): string | undefined {
  if (typeof MediaRecorder === "undefined" || !MediaRecorder.isTypeSupported) return undefined;
  return ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"].find((type) => MediaRecorder.isTypeSupported(type));
}

/** Opens the requested devices and forwards short audio chunks to the local speech IPC. */
export function useAudioCapture() {
  const [stream, setStream] = useState<MediaStream | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const startedAtRef = useRef(0);
  const targetRef = useRef<RecordingTarget | null>(null);
  const pendingChunksRef = useRef(Promise.resolve());
  const stopPromiseRef = useRef<Promise<void> | null>(null);
  const [recorderState, setRecorderState] = useState<"inactive" | "recording" | "paused">("inactive");

  const acquireMedia = useCallback(async (video = false) => {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error("この端末ではカメラとマイクを利用できません。");
    }

    // 設定で選んだマイクを使う(FR-27)。選んでいなければ端末の既定。
    const chosen = await loadMicrophoneId();
    const open = (deviceId: string) => navigator.mediaDevices.getUserMedia({
      audio: audioConstraints(deviceId),
      video,
    });

    let next: MediaStream;
    try {
      next = await open(chosen);
    } catch (error) {
      const name = error instanceof DOMException ? error.name : "";
      // 選んだマイクが抜かれていると exact が通らない。既定に戻して試し直す。
      const deviceGone = name === "OverconstrainedError" || name === "NotFoundError" || name === "DevicesNotFoundError";
      if (chosen !== DEFAULT_MICROPHONE && deviceGone) {
        try {
          next = await open(DEFAULT_MICROPHONE);
        } catch (retry) {
          throw describeMediaError(retry);
        }
      } else {
        throw describeMediaError(error);
      }
    }
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = next;
    setStream(next);
    return next;
  }, []);

  const startRecording = useCallback((target: RecordingTarget, source = streamRef.current) => {
    if (!source?.getAudioTracks().length) throw new Error("マイクが利用できません。");
    if (typeof MediaRecorder === "undefined") throw new Error("この端末では音声録音を利用できません。");
    if (stopPromiseRef.current) throw new Error("録音の停止処理が終わるまでお待ちください。");
    if (recorderRef.current && recorderRef.current.state !== "inactive") {
      throw new Error("すでに録音中です。");
    }
    const audioStream = new MediaStream(source.getAudioTracks());
    const mimeType = preferredAudioType();
    const recorder = new MediaRecorder(audioStream, mimeType ? { mimeType } : undefined);
    targetRef.current = target;
    startedAtRef.current = performance.now();
    pendingChunksRef.current = Promise.resolve();
    recorder.ondataavailable = (event) => {
      const activeTarget = targetRef.current;
      if (!activeTarget || event.data.size === 0) return;
      pendingChunksRef.current = pendingChunksRef.current.then(async () => {
        const data = await event.data.arrayBuffer();
        window.jobuhan.audio.sendChunk({ ...activeTarget, data, offsetMs: Math.round(performance.now() - startedAtRef.current) });
      });
    };
    recorder.onstart = () => setRecorderState("recording");
    recorder.onpause = () => setRecorderState("paused");
    recorder.onresume = () => setRecorderState("recording");
    recorderRef.current = recorder;
    recorder.start(700);
  }, []);

  const stopRecording = useCallback(() => {
    if (stopPromiseRef.current) return stopPromiseRef.current;
    const recorder = recorderRef.current;
    const stopping = (async () => {
      try {
        if (recorder && recorder.state !== "inactive") {
          await new Promise<void>((resolve, reject) => {
            recorder.addEventListener("stop", () => resolve(), { once: true });
            try {
              if (recorder.state !== "inactive") recorder.stop();
              else resolve();
            } catch (error) {
              reject(error);
            }
          });
        }
        await pendingChunksRef.current.catch(() => undefined);
      } finally {
        if (recorderRef.current === recorder) recorderRef.current = null;
        targetRef.current = null;
        setRecorderState("inactive");
      }
    })();
    const shared = stopping.finally(() => {
      if (stopPromiseRef.current === shared) stopPromiseRef.current = null;
    });
    stopPromiseRef.current = shared;
    return shared;
  }, []);

  const pauseRecording = useCallback(() => {
    const recorder = recorderRef.current;
    if (recorder?.state === "recording") recorder.pause();
  }, []);

  const resumeRecording = useCallback(() => {
    const recorder = recorderRef.current;
    if (recorder?.state === "paused") recorder.resume();
  }, []);

  const releaseMedia = useCallback((expectedStream?: MediaStream) => {
    const current = streamRef.current;
    if (expectedStream && current !== expectedStream) {
      expectedStream.getTracks().forEach((track) => track.stop());
      return;
    }
    current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    setStream(null);
  }, []);

  useEffect(() => () => {
    void stopRecording().finally(() => {
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    });
  }, [stopRecording]);

  return { stream, recorderState, acquireMedia, startRecording, stopRecording, pauseRecording, resumeRecording, releaseMedia };
}
