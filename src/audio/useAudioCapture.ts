import { useCallback, useEffect, useRef, useState } from "react";

export type CaptureStatus = "idle" | "recording" | "paused" | "error";

export function useAudioCapture() {
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [status, setStatus] = useState<CaptureStatus>("idle");
  const [error, setError] = useState("");
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const sessionIdRef = useRef(crypto.randomUUID());
  const sequenceRef = useRef(0);

  const acquireMedia = useCallback(async (video = true): Promise<MediaStream> => {
    const existing = streamRef.current;
    if (existing?.getAudioTracks().some((track) => track.readyState === "live")) return existing;
    if (!navigator.mediaDevices?.getUserMedia) throw new Error("この端末ではカメラとマイクを利用できません。");
    try {
      const media = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        video,
      });
      streamRef.current = media;
      setStream(media);
      setError("");
      return media;
    } catch (reason) {
      const message = reason instanceof DOMException && reason.name === "NotAllowedError"
        ? "カメラまたはマイクの使用が許可されませんでした。アプリの権限を確認してください。"
        : "カメラとマイクを起動できませんでした。接続中の機器を確認してください。";
      setError(message);
      setStatus("error");
      throw new Error(message);
    }
  }, []);

  const startRecording = useCallback((media = streamRef.current): void => {
    if (!media?.getAudioTracks().some((track) => track.readyState === "live")) {
      throw new Error("先にマイクを起動してください。");
    }
    if (recorderRef.current?.state === "recording") return;
    if (typeof MediaRecorder === "undefined") throw new Error("この端末では音声録音を利用できません。");

    const mimeType = ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus"]
      .find((candidate) => MediaRecorder.isTypeSupported(candidate));
    const audioOnlyStream = new MediaStream(media.getAudioTracks());
    const recorder = mimeType ? new MediaRecorder(audioOnlyStream, { mimeType }) : new MediaRecorder(audioOnlyStream);
    const chunkMimeType = recorder.mimeType || mimeType || "audio/webm";
    let pendingChunks = Promise.resolve();
    recorder.ondataavailable = (event) => {
      if (!event.data.size) return;
      const sequence = sequenceRef.current++;
      pendingChunks = pendingChunks.then(async () => {
        const data = await event.data.arrayBuffer();
        window.jobuhan?.audio.sendChunk({
          sessionId: sessionIdRef.current,
          sequence,
          mimeType: chunkMimeType,
          data,
        });
      }).catch(() => setError("音声チャンクを送信できませんでした。"));
    };
    recorder.onerror = () => {
      setError("音声の録音中に問題が発生しました。");
      setStatus("error");
    };
    recorder.onstop = () => {
      void pendingChunks.finally(() => {
        if (recorderRef.current === recorder) recorderRef.current = null;
      });
    };
    recorderRef.current = recorder;
    sessionIdRef.current = crypto.randomUUID();
    sequenceRef.current = 0;
    recorder.start(500);
    setStatus("recording");
    setError("");
  }, []);

  const pauseRecording = useCallback(() => {
    if (recorderRef.current?.state === "recording") {
      recorderRef.current.pause();
      setStatus("paused");
    }
  }, []);

  const resumeRecording = useCallback(() => {
    if (recorderRef.current?.state === "paused") {
      recorderRef.current.resume();
      setStatus("recording");
    }
  }, []);

  const stopRecording = useCallback(() => {
    const recorder = recorderRef.current;
    if (recorder && recorder.state !== "inactive") recorder.stop();
    else recorderRef.current = null;
    setStatus("idle");
  }, []);

  const releaseMedia = useCallback(() => {
    const recorder = recorderRef.current;
    if (recorder && recorder.state !== "inactive") recorder.stop();
    recorderRef.current = null;
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    setStream(null);
    setStatus("idle");
  }, []);

  useEffect(() => () => {
    if (recorderRef.current && recorderRef.current.state !== "inactive") recorderRef.current.stop();
    streamRef.current?.getTracks().forEach((track) => track.stop());
  }, []);

  return { stream, status, error, acquireMedia, startRecording, pauseRecording, resumeRecording, stopRecording, releaseMedia };
}
