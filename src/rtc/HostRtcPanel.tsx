import { useEffect, useRef, useState } from "react";
import { InterviewPeer, type PeerConnectionStatus } from "./InterviewPeer";
import type { RoomMessage } from "./protocol";

const connectionLabels: Record<PeerConnectionStatus, string> = {
  new: "未接続",
  connecting: "接続中",
  connected: "接続済み",
  disconnected: "切断されました",
  failed: "接続できませんでした",
  closed: "終了しました",
};

export function HostRtcPanel({
  question,
  questionIndex,
  stream,
  acquireMedia,
  startRecording,
  releaseMedia,
  onAcknowledgement,
}: {
  question: string;
  questionIndex: number;
  stream: MediaStream | null;
  acquireMedia: (video?: boolean) => Promise<MediaStream>;
  startRecording: (stream?: MediaStream) => void;
  releaseMedia: () => void;
  onAcknowledgement: (phrase: string) => void;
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
  const questionIdRef = useRef(String(questionIndex));

  useEffect(() => {
    if (localVideoRef.current) localVideoRef.current.srcObject = stream;
  }, [stream]);

  useEffect(() => {
    if (remoteVideoRef.current) remoteVideoRef.current.srcObject = remoteStream;
  }, [remoteStream]);

  useEffect(() => {
    questionIdRef.current = String(questionIndex);
    if (status === "connected") {
      peerRef.current?.send({ type: "question", id: String(questionIndex), index: questionIndex, text: question });
    }
  }, [question, questionIndex, status]);

  useEffect(() => () => {
    peerRef.current?.close();
    releaseMedia();
  }, [releaseMedia]);

  const startCall = async () => {
    if (isStarting) return;
    setIsStarting(true);
    setError("");
    try {
      const localStream = await acquireMedia(true);
      startRecording(localStream);
      const peer = InterviewPeer.createHost(localStream, {
        onRemoteStream: setRemoteStream,
        onStatus: setStatus,
        onInvalidMessage: () => setError("相手から受け取ったデータの形式を確認できませんでした。"),
        onMessage: (message: RoomMessage) => {
          if (message.type !== "acknowledgement" || message.questionId !== questionIdRef.current) return;
          setLastAck(message.phrase);
          onAcknowledgement(message.phrase);
        },
      });
      peerRef.current = peer;
      setOfferCode(await peer.createOfferCode());
    } catch (reason) {
      peerRef.current?.close();
      peerRef.current = null;
      setOfferCode("");
      setRemoteStream(null);
      releaseMedia();
      setError(reason instanceof Error ? reason.message : "接続を開始できませんでした。");
    } finally {
      setIsStarting(false);
    }
  };

  const acceptAnswer = async () => {
    setError("");
    try {
      if (!peerRef.current) throw new Error("先に招待コードを作成してください。");
      await peerRef.current.acceptAnswerCode(answerCode);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "回答コードを読み取れませんでした。");
    }
  };

  const endCall = () => {
    peerRef.current?.close();
    peerRef.current = null;
    setRemoteStream(null);
    setOfferCode("");
    setAnswerCode("");
    setLastAck("");
    setStatus("closed");
    setConsentAudio(false);
    setConsentVideo(false);
    releaseMedia();
  };

  const reopen = () => {
    setStatus("new");
    setError("");
    setConsentAudio(false);
    setConsentVideo(false);
  };

  return <section className="host-rtc-panel" aria-label="面接相手との接続">
    <div className="rtc-panel-heading">
      <div><strong>面接相手と接続</strong><p>接続コードを相手のアプリと交換します。双方が同意した後、音声・映像を送信します。録音ファイルは保存されません。</p></div>
      <span className={"rtc-status rtc-status-" + status}>{connectionLabels[status]}</span>
    </div>

    <div className="rtc-video-grid">
      <div className="rtc-video-card">
        <video ref={localVideoRef} autoPlay muted playsInline aria-label="あなたのカメラ映像" />
        {!stream && <div className="rtc-video-placeholder"><span>あなた</span><small>カメラを起動すると表示されます</small></div>}
        <span className="rtc-video-label">あなた</span>
      </div>
      <div className="rtc-video-card">
        <video ref={remoteVideoRef} autoPlay playsInline aria-label="面接相手の映像" />
        {!remoteStream && <div className="rtc-video-placeholder"><span>{status === "disconnected" || status === "failed" ? "相手との接続が切れました" : "面接相手の映像を待っています"}</span><small>相手が接続コードを入力すると映像が表示されます</small></div>}
        <span className="rtc-video-label">面接相手</span>
      </div>
    </div>

    {status === "connected" ? <div className="host-connected-tools">
      <div className="partner-question"><small>相手に表示中の質問</small><strong>{question}</strong></div>
      <div className="acknowledgement-status"><span>相手の相づち</span><strong>{lastAck || "まだありません"}</strong></div>
      <button className="button button-outline" type="button" onClick={endCall}>接続を終了</button>
    </div> : <>
      {!offerCode && <div className="rtc-consent-box">
        <strong>開始前に同意してください</strong>
        <label><input type="checkbox" checked={consentVideo} onChange={(event) => setConsentVideo(event.currentTarget.checked)} /> 自分のカメラ映像を面接相手に送信する</label>
        <label><input type="checkbox" checked={consentAudio} onChange={(event) => setConsentAudio(event.currentTarget.checked)} /> 自分のマイク音声を面接相手に送信する</label>
        <p>音声は文字起こし用に端末内のIPCへ渡し、音声・映像は接続後に相手へ送ります。録音ファイルは保存しません。</p>
        <button className="button button-primary" type="button" disabled={!consentVideo || !consentAudio || isStarting} onClick={() => void startCall()}>{isStarting ? "準備中…" : "同意して接続コードを作る"}</button>
      </div>}
      {offerCode && <div className="rtc-signaling-grid">
        <label><strong>1. 招待コード</strong><small>このコードを面接相手へ共有します。相手以外には送らないでください。</small><textarea readOnly value={offerCode} onFocus={(event) => event.currentTarget.select()} /></label>
        <label><strong>2. 相手の回答コード</strong><small>相手が作成した回答コードを貼り付けます。</small><textarea value={answerCode} onChange={(event) => setAnswerCode(event.currentTarget.value)} placeholder="回答コードをここに貼り付け" /></label>
        <div className="rtc-signaling-actions"><button className="button button-primary" type="button" disabled={!answerCode.trim()} onClick={() => void acceptAnswer()}>回答コードで接続</button><button className="button button-outline" type="button" onClick={() => void window.jobuhan?.window.openJoin()}>相手用画面を開く</button><button className="button button-outline" type="button" onClick={endCall}>キャンセル</button></div>
      </div>}
      {(status === "disconnected" || status === "failed" || status === "closed") && <button className="button button-outline" type="button" onClick={reopen}>接続をやり直す</button>}
    </>}
    {error && <p className="rtc-error" role="alert">{error}</p>}
  </section>;
}
