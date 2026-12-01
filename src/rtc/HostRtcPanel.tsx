import { useEffect, useRef, useState } from "react";
import { InterviewPeer, type PeerConnectionStatus } from "./InterviewPeer";
import type { RoomMessage } from "./protocol";
import type { PartnerQuestionStarted, QuestionSource } from "../shared/types";

const connectionLabels: Record<PeerConnectionStatus, string> = {
  new: "未接続", connecting: "接続中", connected: "接続済み", disconnected: "切断されました", failed: "接続できませんでした", closed: "終了しました",
};

export function HostRtcPanel({ question, questionIndex, questionSource, questionReady, canStartCall, stream, acquireMedia, startRecording, stopRecording, releaseMedia, onAcknowledgement, onPartnerQuestion }: {
  question: string;
  questionIndex: number;
  questionSource: QuestionSource;
  questionReady: boolean;
  canStartCall: boolean;
  stream: MediaStream | null;
  acquireMedia: (video?: boolean) => Promise<MediaStream>;
  startRecording: (stream?: MediaStream) => Promise<void>;
  stopRecording: () => Promise<void>;
  releaseMedia: (expectedStream?: MediaStream) => void;
  onAcknowledgement: (phrase: string) => void;
  onPartnerQuestion: (text: string) => Promise<PartnerQuestionStarted>;
}) {
  const [consentVideo, setConsentVideo] = useState(false);
  const [consentAudio, setConsentAudio] = useState(false);
  const [status, setStatus] = useState<PeerConnectionStatus>("new");
  const [isStarting, setIsStarting] = useState(false);
  const [offerCode, setOfferCode] = useState("");
  const [answerCode, setAnswerCode] = useState("");
  const [error, setError] = useState("");
  const [lastAck, setLastAck] = useState("");
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const localVideoRef = useRef<HTMLVideoElement>(null);
  const remoteVideoRef = useRef<HTMLVideoElement>(null);
  const peerRef = useRef<InterviewPeer | null>(null);
  const questionRef = useRef({ id: String(questionIndex), text: question });
  const localStreamRef = useRef<MediaStream | null>(null);
  const recordingStartedRef = useRef(false);
  const recordingStartedQuestionRef = useRef("");
  const autoStartRecordingRef = useRef(true);
  const autoStartNextCallRef = useRef(true);
  const startAttemptRef = useRef(0);
  const startInFlightRef = useRef(false);
  const statusRef = useRef(status);
  const questionSourceRef = useRef(questionSource);
  const questionReadyRef = useRef(questionReady);
  const recordingStartRef = useRef<Promise<void> | null>(null);
  const recordingStopRef = useRef<Promise<void> | null>(null);
  const startRecordingIfReadyRef = useRef<() => void>(() => undefined);
  const partnerQuestionRef = useRef(onPartnerQuestion);
  const partnerQuestionResultsRef = useRef(new Map<string, { promise: Promise<Extract<RoomMessage, { type: "partner-question-result" }>["result"]>; settled: boolean }>());
  const startRecordingRef = useRef(startRecording);
  const stopRecordingRef = useRef(stopRecording);
  const releaseMediaRef = useRef(releaseMedia);

  useEffect(() => { if (localVideoRef.current) localVideoRef.current.srcObject = stream; }, [stream]);
  useEffect(() => { if (remoteVideoRef.current) remoteVideoRef.current.srcObject = remoteStream; }, [remoteStream]);
  useEffect(() => {
    startRecordingRef.current = startRecording;
    stopRecordingRef.current = stopRecording;
    releaseMediaRef.current = releaseMedia;
    partnerQuestionRef.current = onPartnerQuestion;
    questionSourceRef.current = questionSource;
    questionReadyRef.current = questionReady;
    statusRef.current = status;
  }, [onPartnerQuestion, questionReady, questionSource, releaseMedia, startRecording, status, stopRecording]);
  useEffect(() => {
    const nextQuestionKey = `${questionSource}:${questionIndex}`;
    if (recordingStartedQuestionRef.current !== nextQuestionKey) {
      recordingStartedQuestionRef.current = nextQuestionKey;
      recordingStartedRef.current = false;
    }
    questionRef.current = { id: String(questionIndex), text: question };
    if (status !== "connected") return;
    peerRef.current?.send({ type: "question-source", source: questionSource });
    if (questionSource === "app" && questionReady) {
      peerRef.current?.send({ type: "question", id: String(questionIndex), index: questionIndex, text: question });
    }
  }, [question, questionIndex, questionReady, questionSource, status]);
  useEffect(() => {
    if (status === "connected" && questionReady) startRecordingIfReadyRef.current();
  }, [questionIndex, questionReady, questionSource, status]);
  useEffect(() => () => {
    startAttemptRef.current += 1;
    peerRef.current?.close();
    void (async () => {
      await recordingStartRef.current?.catch(() => undefined);
      await stopRecordingRef.current();
    })().catch(() => undefined);
  }, []);

  startRecordingIfReadyRef.current = () => {
    const questionKey = `${questionSourceRef.current}:${questionRef.current.id}`;
    if (recordingStartedQuestionRef.current !== questionKey) {
      recordingStartedQuestionRef.current = questionKey;
      recordingStartedRef.current = false;
    }
    if (!autoStartRecordingRef.current || statusRef.current !== "connected" || !questionReadyRef.current || recordingStartedRef.current || recordingStopRef.current) return;
    const local = localStreamRef.current;
    if (!local) return;
    recordingStartedRef.current = true;
    const starting = startRecordingRef.current(local);
    recordingStartRef.current = starting;
    void starting.catch((reason: unknown) => {
      recordingStartedRef.current = false;
      setError(reason instanceof Error ? reason.message : "録音を開始できませんでした。");
    }).finally(() => { if (recordingStartRef.current === starting) recordingStartRef.current = null; });
  };

  const handlePartnerQuestion = (message: Extract<RoomMessage, { type: "partner-question" }>, peer: InterviewPeer) => {
    const respond = (result: Extract<RoomMessage, { type: "partner-question-result" }>["result"]) => {
      peer.send({ type: "partner-question-result", requestId: message.requestId, result });
    };
    let cached = partnerQuestionResultsRef.current.get(message.requestId);
    if (!cached) {
      const promise = (async () => {
        if (questionSourceRef.current !== "partner") return { ok: false as const, error: "この練習ではアプリが質問を出します。" };
        try {
          const result = await partnerQuestionRef.current(message.text);
          return { ok: true as const, turnId: result.turnId, seq: result.seq };
        } catch (reason) {
          const detail = reason instanceof Error ? reason.message : "質問を登録できませんでした。";
          return { ok: false as const, error: detail.slice(0, 500) || "質問を登録できませんでした." };
        }
      })();
      cached = { promise, settled: false };
      partnerQuestionResultsRef.current.set(message.requestId, cached);
      void promise.then(() => {
        if (!cached) return;
        cached.settled = true;
        if (partnerQuestionResultsRef.current.size <= 100) return;
        const oldestSettled = [...partnerQuestionResultsRef.current.entries()].find(([id, entry]) => id !== message.requestId && entry.settled);
        if (oldestSettled) partnerQuestionResultsRef.current.delete(oldestSettled[0]);
      });
    }
    void cached.promise.then(respond);
  };

  const startCall = async () => {
    if (isStarting || startInFlightRef.current) return;
    if (!canStartCall) {
      setError("回答の録音・保存が終わってから接続を開始してください。");
      return;
    }
    startInFlightRef.current = true;
    const attempt = ++startAttemptRef.current;
    let local: MediaStream | null = null;
    let peer: InterviewPeer | null = null;
    autoStartRecordingRef.current = autoStartNextCallRef.current;
    autoStartNextCallRef.current = true;
    setIsStarting(true);
    setError("");
    try {
      local = await acquireMedia(true);
      if (attempt !== startAttemptRef.current) {
        local.getTracks().forEach((track) => track.stop());
        releaseMediaRef.current(local);
        return;
      }
      localStreamRef.current = local;
      peer = InterviewPeer.createHost(local, {
        onRemoteStream: setRemoteStream,
        onStatus: (nextStatus) => {
          statusRef.current = nextStatus;
          setStatus(nextStatus);
          if (nextStatus === "failed" || nextStatus === "closed") setRemoteStream(null);
          if (nextStatus === "failed") {
            autoStartRecordingRef.current = false;
            recordingStartedRef.current = false;
            const starting = recordingStartRef.current;
            const stopping = Promise.resolve(starting).catch(() => undefined).then(() => stopRecordingRef.current());
            recordingStopRef.current = stopping;
            void stopping.catch((reason: unknown) => {
              setError(reason instanceof Error ? reason.message : "録音を停止できませんでした。");
            }).finally(() => {
              if (recordingStopRef.current === stopping) recordingStopRef.current = null;
              if (statusRef.current === "connected") startRecordingIfReadyRef.current();
            });
          }
          if (nextStatus === "connected") startRecordingIfReadyRef.current();
        },
        onInvalidMessage: () => setError("相手から受け取ったデータの形式を確認できませんでした。"),
        onMessage: (message: RoomMessage) => {
          if (message.type === "acknowledgement" && message.questionId === questionRef.current.id) {
            setLastAck(message.phrase);
            onAcknowledgement(message.phrase);
          } else if (message.type === "partner-question") {
            handlePartnerQuestion(message, peer!);
          }
        },
      });
      peerRef.current = peer;
      const offer = await peer.createOfferCode();
      if (attempt !== startAttemptRef.current) {
        peer.close();
        local.getTracks().forEach((track) => track.stop());
        if (peerRef.current === peer) peerRef.current = null;
        if (localStreamRef.current === local) localStreamRef.current = null;
        releaseMediaRef.current(local);
        return;
      }
      setOfferCode(offer);
    } catch (reason) {
      peer?.close();
      if (peerRef.current === peer) peerRef.current = null;
      if (local) {
        local.getTracks().forEach((track) => track.stop());
        if (localStreamRef.current === local) localStreamRef.current = null;
        releaseMediaRef.current(local);
      }
      if (attempt === startAttemptRef.current) {
        setOfferCode("");
        setRemoteStream(null);
        await stopRecordingRef.current();
        recordingStartedRef.current = false;
        setError(reason instanceof Error ? reason.message : "接続を開始できませんでした。");
      }
    } finally {
      startInFlightRef.current = false;
      if (attempt === startAttemptRef.current) setIsStarting(false);
    }
  };

  const acceptAnswer = async () => {
    setError("");
    try {
      if (!peerRef.current) throw new Error("先に招待コードを作成してください。");
      await peerRef.current.acceptAnswerCode(answerCode);
    } catch (reason) { setError(reason instanceof Error ? reason.message : "回答コードを読み取れませんでした。"); }
  };

  const endCall = async () => {
    startAttemptRef.current += 1;
    const endingStream = localStreamRef.current;
    peerRef.current?.close();
    peerRef.current = null;
    try {
      await recordingStartRef.current?.catch(() => undefined);
      await stopRecording();
    } finally {
      recordingStartedRef.current = false;
      recordingStartedQuestionRef.current = "";
      localStreamRef.current = null;
      setRemoteStream(null);
      setOfferCode("");
      setAnswerCode("");
      setLastAck("");
      statusRef.current = "closed";
      setStatus("closed");
      setConsentAudio(false);
      setConsentVideo(false);
      releaseMedia(endingStream ?? undefined);
    }
  };

  const retryCall = async () => {
    setError("");
    try {
      await endCall();
      autoStartNextCallRef.current = false;
      setStatus("new");
    } catch (reason) {
      setError(reason instanceof Error ? `${reason.message} 回答は「回答を保存し直す」から再試行できます。` : "回答を保存できませんでした。回答を保存し直してください。");
    }
  };

  const handleEndCall = async () => {
    setError("");
    try {
      await endCall();
    } catch (reason) {
      setError(reason instanceof Error ? `${reason.message} 回答は「回答を保存し直す」から再試行できます。` : "回答を保存できませんでした。回答を保存し直してください。");
    }
  };

  return <section className="host-rtc-panel" aria-label="面接相手との接続">
    <div className="rtc-panel-heading"><div><strong>面接相手と接続</strong><p>招待コードを交換して接続します。音声・映像は同意後に相手へ送信されます。</p></div><span className={"rtc-status rtc-status-" + status}>{connectionLabels[status]}</span></div>
    <div className="rtc-video-grid">
      <div className="rtc-video-card"><video ref={localVideoRef} autoPlay muted playsInline aria-label="あなたのカメラ映像" />{!stream && <div className="rtc-video-placeholder"><span>あなた</span><small>同意後にカメラが起動します</small></div>}<span className="rtc-video-label">あなた</span></div>
      <div className="rtc-video-card"><video ref={remoteVideoRef} autoPlay playsInline aria-label="面接相手の映像" />{!remoteStream && <div className="rtc-video-placeholder"><span>{status === "disconnected" || status === "failed" ? "相手との接続が切れました" : "面接相手の映像を待っています"}</span><small>相手が接続すると表示されます</small></div>}<span className="rtc-video-label">面接相手</span></div>
    </div>
    {status === "connected" ? <div className="host-connected-tools"><div className="partner-question"><small>相手に表示中の質問</small><strong>{question}</strong></div><div className="acknowledgement-status"><span>相手の相づち</span><strong>{lastAck || "まだありません"}</strong></div><button className="button button-outline" type="button" onClick={() => void handleEndCall()}>接続を終了</button></div> : <>
      {!offerCode && <div className="rtc-consent-box"><strong>開始前に同意してください</strong><label><input type="checkbox" checked={consentVideo} onChange={(event) => setConsentVideo(event.currentTarget.checked)} /> 自分のカメラ映像を面接相手に送信する</label><label><input type="checkbox" checked={consentAudio} onChange={(event) => setConsentAudio(event.currentTarget.checked)} /> 自分のマイク音声を面接相手に送信する</label><p>マイク音声は文字起こしにも使います。音声・映像ファイルは保存しません。</p><button className="button button-primary" type="button" disabled={!consentVideo || !consentAudio || isStarting || !canStartCall} onClick={() => void startCall()}>{isStarting ? "準備中…" : "同意して接続コードを作る"}</button></div>}
      {offerCode && <div className="rtc-signaling-grid"><label><strong>1. 招待コード</strong><small>面接相手用画面にコピーして共有してください。</small><textarea readOnly value={offerCode} onFocus={(event) => event.currentTarget.select()} /></label><label><strong>2. 相手の回答コード</strong><small>相手が作成した回答コードを貼り付けます。</small><textarea value={answerCode} onChange={(event) => setAnswerCode(event.currentTarget.value)} placeholder="回答コードをここに貼り付け" /></label><div className="rtc-signaling-actions"><button className="button button-primary" type="button" disabled={!answerCode.trim()} onClick={() => void acceptAnswer()}>回答コードで接続</button><button className="button button-outline" type="button" onClick={() => void window.jobuhan.window.openJoin()}>相手用画面を開く</button><button className="button button-outline" type="button" onClick={() => void handleEndCall()}>キャンセル</button></div></div>}
      {(status === "disconnected" || status === "failed" || status === "closed") && <button className="button button-outline" type="button" onClick={() => void retryCall()}>接続をやり直す</button>}
    </>}
    {error && <p className="rtc-error" role="alert">{error}</p>}
  </section>;
}
