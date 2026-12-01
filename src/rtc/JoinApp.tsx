import { useCallback, useEffect, useRef, useState } from "react";
import { InterviewPeer, type PeerConnectionStatus } from "./InterviewPeer";
import type { RoomMessage } from "./protocol";
import type { QuestionSource } from "../shared/types";

const statusLabels: Record<PeerConnectionStatus, string> = {
  new: "未接続", connecting: "接続中", connected: "接続済み", disconnected: "切断されました", failed: "接続できませんでした", closed: "終了しました",
};

export default function JoinApp() {
  const [consentVideo, setConsentVideo] = useState(false);
  const [consentAudio, setConsentAudio] = useState(false);
  const [offerCode, setOfferCode] = useState("");
  const [answerCode, setAnswerCode] = useState("");
  const [status, setStatus] = useState<PeerConnectionStatus>("new");
  const [question, setQuestion] = useState<Extract<RoomMessage, { type: "question" }> | null>(null);
  const [questionSource, setQuestionSource] = useState<QuestionSource | null>(null);
  const [partnerQuestion, setPartnerQuestion] = useState("");
  const [partnerQuestionDraft, setPartnerQuestionDraft] = useState("");
  const [pendingQuestionId, setPendingQuestionId] = useState<string | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [waiting, setWaiting] = useState(false);
  const peerRef = useRef<InterviewPeer | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const localVideoRef = useRef<HTMLVideoElement>(null);
  const remoteVideoRef = useRef<HTMLVideoElement>(null);
  const questionRef = useRef<typeof question>(null);
  const questionSourceRef = useRef<QuestionSource | null>(null);
  const pendingQuestionRef = useRef<{ id: string; text: string } | null>(null);
  const pendingQuestionTimerRef = useRef<number | null>(null);
  const joinAttemptRef = useRef(0);

  const clearPendingQuestionTimer = useCallback(() => {
    if (pendingQuestionTimerRef.current !== null) window.clearTimeout(pendingQuestionTimerRef.current);
    pendingQuestionTimerRef.current = null;
  }, []);

  useEffect(() => { questionRef.current = question; }, [question]);
  useEffect(() => { if (localVideoRef.current) localVideoRef.current.srcObject = localStream; }, [localStream]);
  useEffect(() => { if (remoteVideoRef.current) remoteVideoRef.current.srcObject = remoteStream; }, [remoteStream]);
  useEffect(() => () => {
    joinAttemptRef.current += 1;
    clearPendingQuestionTimer();
    peerRef.current?.close();
    localStreamRef.current?.getTracks().forEach((track) => track.stop());
  }, [clearPendingQuestionTimer]);

  const join = async () => {
    if (waiting) return;
    const attempt = ++joinAttemptRef.current;
    let local: MediaStream | null = null;
    let session: InterviewPeer | null = null;
    setError("");
    setNotice("");
    setWaiting(true);
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error("この端末ではカメラとマイクを利用できません。");
      local = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: true });
      if (attempt !== joinAttemptRef.current) {
        local.getTracks().forEach((track) => track.stop());
        return;
      }
      localStreamRef.current = local;
      setLocalStream(local);
      const joined = await InterviewPeer.joinOffer(offerCode, local, {
        onRemoteStream: (stream) => { if (attempt === joinAttemptRef.current) setRemoteStream(stream); },
        onStatus: (nextStatus) => {
          if (attempt !== joinAttemptRef.current) return;
          setStatus(nextStatus);
          if (nextStatus === "failed" || nextStatus === "closed") setRemoteStream(null);
        },
        onInvalidMessage: () => { if (attempt === joinAttemptRef.current) setError("受け取ったデータの形式を確認できませんでした。"); },
        onMessage: (message: RoomMessage) => {
          if (attempt !== joinAttemptRef.current) return;
          if (message.type === "question-source") {
            if (questionSourceRef.current === message.source) return;
            questionSourceRef.current = message.source;
            setQuestionSource(message.source);
            setQuestion(null);
            setPartnerQuestion("");
            pendingQuestionRef.current = null;
            setPendingQuestionId(null);
            clearPendingQuestionTimer();
            setNotice("");
            setError("");
            return;
          }
          if (message.type === "question") {
            setQuestion(message);
            return;
          }
          if (message.type !== "partner-question-result") return;
          const pending = pendingQuestionRef.current;
          if (!pending || pending.id !== message.requestId) return;
          pendingQuestionRef.current = null;
          clearPendingQuestionTimer();
          setPendingQuestionId(null);
          if (message.result.ok) {
            setPartnerQuestion(pending.text);
            setPartnerQuestionDraft((current) => current === pending.text ? "" : current);
            setError("");
            setNotice("質問を面接練習中の人に送りました。");
          } else {
            setError(message.result.error);
            setNotice("");
          }
        },
      });
      session = joined.session;
      if (attempt !== joinAttemptRef.current) {
        session.close();
        local.getTracks().forEach((track) => track.stop());
        if (localStreamRef.current === local) {
          localStreamRef.current = null;
          setLocalStream(null);
        }
        return;
      }
      peerRef.current = session;
      setAnswerCode(joined.answerCode);
    } catch (reason) {
      session?.close();
      local?.getTracks().forEach((track) => track.stop());
      if (local && localStreamRef.current === local) {
        localStreamRef.current = null;
        setLocalStream(null);
      }
      if (attempt === joinAttemptRef.current) {
        setError(reason instanceof Error ? reason.message : "接続を開始できませんでした。");
        setStatus("new");
      }
    } finally { if (attempt === joinAttemptRef.current) setWaiting(false); }
  };

  const sendAcknowledgement = (phrase: "はい" | "なるほど" | "分かりました") => {
    const current = questionRef.current;
    if (!current || !peerRef.current?.send({ type: "acknowledgement", questionId: current.id, phrase })) {
      setNotice("面接相手との接続を確認してください。");
      return;
    }
    setNotice(`「${phrase}」を面接相手に送りました。`);
  };

  const sendPartnerQuestion = () => {
    const text = partnerQuestionDraft.trim();
    if (!text || status !== "connected" || pendingQuestionId !== null) return;
    const pending = pendingQuestionRef.current;
    if (pending && pending.text !== text) {
      setError("前の質問の結果を確認できていません。同じ質問を再送してください。");
      return;
    }
    const id = pending?.id ?? crypto.randomUUID();
    pendingQuestionRef.current = pending ?? { id, text };
    setPendingQuestionId(id);
    setError("");
    setNotice("質問を送信しています…");
    if (!peerRef.current?.send({ type: "partner-question", requestId: id, text })) {
      setPendingQuestionId(null);
      clearPendingQuestionTimer();
      setNotice("");
      setError("接続を確認して、もう一度お試しください。");
      return;
    }
    clearPendingQuestionTimer();
    pendingQuestionTimerRef.current = window.setTimeout(() => {
      if (pendingQuestionRef.current?.id !== id) return;
      pendingQuestionTimerRef.current = null;
      setPendingQuestionId(null);
      setNotice("応答が届きませんでした。質問が登録されているか確認し、未登録なら同じ質問を再送してください。");
    }, 15_000);
  };

  const endSession = () => {
    joinAttemptRef.current += 1;
    peerRef.current?.close();
    peerRef.current = null;
    localStreamRef.current?.getTracks().forEach((track) => track.stop());
    localStreamRef.current = null;
    setLocalStream(null);
    setRemoteStream(null);
    setQuestion(null);
    setQuestionSource(null);
    setPartnerQuestion("");
    setPartnerQuestionDraft("");
    pendingQuestionRef.current = null;
    clearPendingQuestionTimer();
    setPendingQuestionId(null);
    setAnswerCode("");
    setStatus("closed");
    questionSourceRef.current = null;
    setConsentVideo(false);
    setConsentAudio(false);
  };

  const reset = () => {
    endSession();
    setOfferCode("");
    setError("");
    setNotice("");
    setStatus("new");
  };

  return <div className="join-window">
    <header className="join-topbar"><div className="join-brand"><img src="./figma/app-topbar-leaf.svg" alt="" /><strong>じょぶはん</strong><span>面接相手用</span></div><div className="join-window-controls"><button type="button" aria-label="最小化" onClick={() => void window.jobuhan.window.minimize()}><img src="./figma/window-minimize.svg" alt="" /></button><button type="button" aria-label="最大化" onClick={() => void window.jobuhan.window.toggleMaximize()}><img src="./figma/window-maximize.svg" alt="" /></button><button type="button" aria-label="閉じる" onClick={() => void window.jobuhan.window.close()}><img src="./figma/window-close.svg" alt="" /></button></div></header>
    <main className="join-content"><header className="join-heading"><span>1on1 面接練習</span><h1>面接相手用画面</h1><p>接続コードで参加すると、質問を確認して相づちを送れます。</p></header>
      <div className="join-layout"><section className="join-connection-card"><div className="join-card-heading"><div><small>接続状態</small><strong>{statusLabels[status]}</strong></div><span className={"rtc-status rtc-status-" + status}>{statusLabels[status]}</span></div>
        <div className="rtc-video-grid join-video-grid"><div className="rtc-video-card"><video ref={remoteVideoRef} autoPlay playsInline aria-label="面接練習をしている人の映像" />{!remoteStream && <div className="rtc-video-placeholder"><span>{status === "disconnected" || status === "failed" ? "相手との接続が切れました" : "相手の映像を待っています"}</span><small>接続すると映像が表示されます</small></div>}<span className="rtc-video-label">面接練習中の人</span></div><div className="rtc-video-card"><video ref={localVideoRef} autoPlay muted playsInline aria-label="あなたのカメラ映像" />{!localStream && <div className="rtc-video-placeholder"><span>あなた</span><small>同意後にカメラが起動します</small></div>}<span className="rtc-video-label">あなた</span></div></div>
        {!answerCode && <div className="join-consent-box"><strong>参加前に同意してください</strong><label><input type="checkbox" checked={consentVideo} onChange={(event) => setConsentVideo(event.currentTarget.checked)} /> 自分のカメラ映像を面接相手に送信する</label><label><input type="checkbox" checked={consentAudio} onChange={(event) => setConsentAudio(event.currentTarget.checked)} /> 自分のマイク音声を面接相手に送信する</label><p>音声と映像は接続中にのみ利用します。アプリに録音・保存しません。</p><label className="join-code-field"><strong>招待コード</strong><textarea value={offerCode} onChange={(event) => setOfferCode(event.currentTarget.value)} placeholder="面接練習をする人から受け取ったコード" /></label><button className="button button-primary" type="button" disabled={!consentVideo || !consentAudio || !offerCode.trim() || waiting} onClick={() => void join()}>{waiting ? "接続準備中…" : "同意して参加する"}</button></div>}
        {answerCode && <div className="join-answer-box"><strong>回答コードを返してください</strong><p>このコードを面接練習をする人へ共有すると、接続が始まります。</p><textarea readOnly value={answerCode} onFocus={(event) => event.currentTarget.select()} aria-label="回答コード" /><button className="button button-outline" type="button" onClick={endSession}>接続を終了</button></div>}
        {(status === "failed" || status === "disconnected" || status === "closed") && <button className="button button-outline" type="button" onClick={reset}>もう一度接続する</button>}
      </section><section className="join-question-card" aria-live="polite">
        {questionSource === "partner" ? <>
          <small>面接練習中の人へ質問を送る</small>
          <h2>{partnerQuestion || "質問を入力して送信してください。"}</h2>
          <label className="join-code-field"><strong>質問文</strong><textarea maxLength={2000} value={partnerQuestionDraft} onChange={(event) => setPartnerQuestionDraft(event.currentTarget.value)} placeholder="例：学生時代に一番力を入れたことは何ですか？" /></label>
          <button className="button button-primary" type="button" disabled={status !== "connected" || !partnerQuestionDraft.trim() || pendingQuestionId !== null} onClick={sendPartnerQuestion}>{pendingQuestionId ? "送信中…" : "質問を送る"}</button>
        </> : <>
          <small>{questionSource === "app" ? "面接官からの質問" : "練習形式を待っています"}</small>
          <h2>{question?.text ?? "接続すると質問がここに表示されます。"}</h2>
          {question && <div className="join-ack-actions"><span>相づちを送る</span><button type="button" disabled={status !== "connected"} onClick={() => sendAcknowledgement("はい")}>はい</button><button type="button" disabled={status !== "connected"} onClick={() => sendAcknowledgement("なるほど")}>なるほど</button><button type="button" disabled={status !== "connected"} onClick={() => sendAcknowledgement("分かりました")}>分かりました</button></div>}
        </>}
        {notice && <p className="join-notice" role="status">{notice}</p>}{error && <p className="rtc-error" role="alert">{error}</p>}
      </section></div>
    </main>
  </div>;
}
