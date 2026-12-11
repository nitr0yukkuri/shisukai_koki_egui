import { useCallback, useEffect, useRef, useState } from "react";
import { questions } from "../app/data";
import { setPracticeCleanup, waitForPracticeCleanup } from "../app/practice-lifecycle";
import type { Mode } from "../app/types";
import { ANSWER_TEXT_MAX_LENGTH, type MetricsUpdateEvent, type PartnerQuestionStarted, type PracticePrompt, type QuestionSource, type SttFinalEvent, type SttPartialEvent, type SttErrorEvent } from "../shared/types";
import { Image } from "../components/Image";
import { MicLevelMeter } from "../components/MicLevelMeter";
import { useAudioCapture } from "../audio/useAudioCapture";
import { HostRtcPanel } from "../rtc/HostRtcPanel";
import "../rtc/join.css";
import { useGazeAttention, type GazeStatus } from "../gaze/useGazeAttention";

export function PracticePage({ mode, questionSource, question, setQuestion, setAnswer, finish, hint, notify, onGazeStatusChange }: {
  mode: Mode; question: number; setQuestion: (index: number) => void;
  questionSource: QuestionSource;
  setAnswer: (value: string) => void;
  finish: (sessionId: number) => void;
  hint: () => void; notify: (message: string) => void; onGazeStatusChange: (status: GazeStatus) => void;
}) {
  const isSolo = mode === "solo";
  const media = useAudioCapture();
  const [sessionId, setSessionId] = useState<number | null>(null);
  const notifyRef = useRef(notify);
  const sessionIdRef = useRef<number | null>(null);
  const finishPromiseRef = useRef<Promise<void> | null>(null);
  const [prompt, setPrompt] = useState<PracticePrompt | null>(null);
  const [partnerPrompt, setPartnerPrompt] = useState<PartnerQuestionStarted | null>(null);
  const [hasActiveQuestion, setHasActiveQuestion] = useState(false);
  const turnIdRef = useRef<number | null>(null);
  const activeTurnRef = useRef<{ sessionId: number; turnId: number } | null>(null);
  const [loadingSession, setLoadingSession] = useState(true);
  const [recording, setRecording] = useState(false);
  // 録音中かどうかを即座に読む。state は次の描画まで変わらず、
  // 同じ処理の中で止めて始め直す判定に使えない。
  const recordingRef = useRef(false);
  useGazeAttention(isSolo ? media.stream : null, isSolo && recording, onGazeStatusChange);
  const [savingAnswer, setSavingAnswer] = useState(false);
  const [answerNeedsSave, setAnswerNeedsSave] = useState(false);
  const [answerSaved, setAnswerSaved] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [transcript, setTranscript] = useState("");
  const transcriptRef = useRef("");
  const [partial, setPartial] = useState("");
  const [metrics, setMetrics] = useState<MetricsUpdateEvent["metrics"] | null>(null);
  const [speechError, setSpeechError] = useState("");
  const [acknowledgement, setAcknowledgement] = useState("");
  const [actionBusy, setActionBusy] = useState(false);
  const [startingAnswer, setStartingAnswer] = useState(false);
  const startingAnswerRef = useRef(false);
  const startAnswerPromiseRef = useRef<Promise<void> | null>(null);
  const stopAnswerPromiseRef = useRef<Promise<void> | null>(null);
  const manualEditRef = useRef(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  useEffect(() => { notifyRef.current = notify; }, [notify]);

  useEffect(() => {
    let cancelled = false;
    let pendingStart: Promise<void> | null = null;
    const previousLifecycle = waitForPracticeCleanup();
    const activeQuestionSource: QuestionSource = isSolo ? "app" : questionSource;
    setLoadingSession(true);
    setSessionId(null);
    setPrompt(null);
    setPartnerPrompt(null);
    setHasActiveQuestion(false);
    recordingRef.current = false;
    setRecording(false);
    setAnswerNeedsSave(false);
    setAnswerSaved(false);
    manualEditRef.current = false;
    transcriptRef.current = "";
    setTranscript("");
    setPartial("");
    setMetrics(null);
    setSpeechError("");

    const startTimer = window.setTimeout(() => {
      pendingStart = previousLifecycle.then(async () => {
        if (cancelled) return;
        const result = activeQuestionSource === "partner"
          ? await window.jobuhan.practice.start({ mode: "one_on_one", questionSource: "partner", questionCount: 5 })
          : await window.jobuhan.practice.start({ mode: isSolo ? "solo" : "one_on_one", questionSource: "app", questionCount: 5 });
        if (!result.ok) throw new Error(result.error.message);
        if (cancelled) {
          const finished = await window.jobuhan.practice.finish(result.data.sessionId, true);
          if (!finished.ok) throw new Error(finished.error.message);
          return;
        }
        sessionIdRef.current = result.data.sessionId;
        setSessionId(result.data.sessionId);
        if (result.data.questionSource === "app") {
          setPrompt(result.data.prompt);
          turnIdRef.current = result.data.prompt.turnId;
          setHasActiveQuestion(true);
        } else {
          setPrompt(null);
          setPartnerPrompt(null);
          turnIdRef.current = null;
          setHasActiveQuestion(false);
        }
      }).catch((error: unknown) => {
        if (!cancelled) notifyRef.current(error instanceof Error ? error.message : "練習を開始できませんでした。");
      }).finally(() => { if (!cancelled) setLoadingSession(false); });
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(startTimer);
      const cleanup = previousLifecycle.then(async () => {
        if (pendingStart) await pendingStart;
        if (startAnswerPromiseRef.current) await startAnswerPromiseRef.current.catch(() => undefined);
        if (stopAnswerPromiseRef.current) await stopAnswerPromiseRef.current.catch(() => undefined);
        if (finishPromiseRef.current) await finishPromiseRef.current.catch(() => undefined);
        const activeSessionId = sessionIdRef.current;
        const activeTurn = activeTurnRef.current;
        sessionIdRef.current = null;
        await media.stopRecording();
        try {
          if (activeSessionId) {
            if (activeTurn?.sessionId === activeSessionId) {
              const manualAnswer = manualEditRef.current
                ? transcriptRef.current
                : undefined;
              const ended = await window.jobuhan.practice.endAnswer(activeTurn.sessionId, activeTurn.turnId, manualAnswer);
              if (!ended.ok) throw new Error(ended.error.message);
            } else if (manualEditRef.current && turnIdRef.current !== null) {
              const ended = await window.jobuhan.practice.endAnswer(activeSessionId, turnIdRef.current, transcriptRef.current);
              if (!ended.ok) throw new Error(ended.error.message);
            }
            const finished = await window.jobuhan.practice.finish(activeSessionId, true);
            if (!finished.ok) throw new Error(finished.error.message);
          }
        } finally {
          if (activeTurnRef.current?.sessionId === activeSessionId) activeTurnRef.current = null;
          media.releaseMedia();
        }
      });
      setPracticeCleanup(cleanup.catch((error: unknown) => {
        notifyRef.current(error instanceof Error ? error.message : "練習を終了できませんでした。");
      }));
    };
  }, [isSolo, questionSource, media.releaseMedia, media.stopRecording]);

  useEffect(() => {
    const unsubscribe = [
      window.jobuhan.speech.onPartial((event: SttPartialEvent) => {
        if (event.sessionId === activeTurnRef.current?.sessionId && event.turnId === activeTurnRef.current.turnId) setPartial(event.text);
      }),
      window.jobuhan.speech.onFinal((event: SttFinalEvent) => {
        if (event.sessionId !== activeTurnRef.current?.sessionId || event.turnId !== activeTurnRef.current.turnId) return;
        setTranscript((current) => {
          const next = current + event.text;
          transcriptRef.current = next;
          return next;
        });
        setPartial("");
      }),
      window.jobuhan.speech.onMetrics((event: MetricsUpdateEvent) => {
        if (event.sessionId === activeTurnRef.current?.sessionId && event.turnId === activeTurnRef.current.turnId) setMetrics(event.metrics);
      }),
      window.jobuhan.speech.onError((event: SttErrorEvent) => {
        if (event.sessionId === activeTurnRef.current?.sessionId && event.turnId === activeTurnRef.current.turnId) setSpeechError(event.message);
      }),
    ];
    return () => unsubscribe.forEach((stop) => stop());
  }, []);

  useEffect(() => {
    if (!recording) return;
    const startedAt = Date.now() - elapsed * 1000;
    const timer = window.setInterval(() => setElapsed(Math.floor((Date.now() - startedAt) / 1000)), 1000);
    return () => window.clearInterval(timer);
  }, [recording]);

  /**
   * 一人モードで、質問をまたいでも録り続けるかどうか。
   *
   * 質問が変わるたびに録音ボタンを押させると、話す支度のたびに手が止まる。
   * 一度始めたら、止めるか最後まで終えるまで続ける。
   * 中では質問ごとに録り直している(回答は質問ごとに分けて保存するため)が、
   * 押す側からは切れ目なく続いているように見える。
   */
  const keepRecordingRef = useRef(false);

  const startAnswer = useCallback(async (providedStream?: MediaStream) => {
    if (startingAnswerRef.current) return;
    if (recordingRef.current || activeTurnRef.current) return;
    if (manualEditRef.current && !answerSaved) {
      throw new Error("入力した回答を保存してから録音を開始してください。");
    }
    if (!hasActiveQuestion || turnIdRef.current === null) {
      throw new Error("面接相手から質問が届くまで、回答を開始できません。");
    }
    if (answerNeedsSave) throw new Error("先に前の回答を保存してください。");
    startingAnswerRef.current = true;
    setStartingAnswer(true);
    const currentSessionId = sessionIdRef.current;
    if (!currentSessionId) {
      startingAnswerRef.current = false;
      setStartingAnswer(false);
      throw new Error("練習の準備ができていません。少し待ってからもう一度お試しください。");
    }
    let source = providedStream ?? media.stream;
    let acquiredHere = false;
    let begun: { turnId: number } | null = null;
    const starting = (async () => {
      try {
        if (!source || (isSolo && !source.getVideoTracks().some((track) => track.readyState === "live"))) {
          if (isSolo) {
            try {
              source = await media.acquireMedia(true);
            } catch {
              // Keep audio-only practice available when no camera is connected or permission is declined.
              source = await media.acquireMedia(false);
            }
          } else {
            source = await media.acquireMedia(true);
          }
          acquiredHere = true;
        }
        const result = await window.jobuhan.practice.beginAnswer(currentSessionId);
        if (!result.ok) throw new Error(result.error.message);
        begun = result.data;
        activeTurnRef.current = { sessionId: currentSessionId, turnId: begun.turnId };
        turnIdRef.current = begun.turnId;
        setAnswerSaved(false);
        setAnswerNeedsSave(false);
        transcriptRef.current = "";
        setTranscript("");
        setAnswer("");
        setPartial("");
        setMetrics(null);
        setSpeechError("");
        setElapsed(0);
        manualEditRef.current = false;
        media.startRecording({ sessionId: currentSessionId, turnId: begun.turnId }, source);
        recordingRef.current = true;
        if (isSolo) keepRecordingRef.current = true;
        setRecording(true);
      } catch (error) {
        if (begun) {
          activeTurnRef.current = null;
          await window.jobuhan.practice.endAnswer(currentSessionId, begun.turnId);
        }
        if (acquiredHere && source) media.releaseMedia(source);
        throw error;
      } finally {
        startingAnswerRef.current = false;
        setStartingAnswer(false);
      }
    })();
    startAnswerPromiseRef.current = starting;
    try { await starting; }
    finally { if (startAnswerPromiseRef.current === starting) startAnswerPromiseRef.current = null; }
  }, [answerNeedsSave, answerSaved, hasActiveQuestion, isSolo, media, questionSource, setAnswer]);

  const stopAnswer = useCallback(async (manualAnswer?: string, keepMedia = false) => {
    if (stopAnswerPromiseRef.current) return stopAnswerPromiseRef.current;
    if (!recordingRef.current && !activeTurnRef.current) return;
    const stopping = (async () => {
      recordingRef.current = false;
      if (!keepMedia) keepRecordingRef.current = false;
      setRecording(false);
      setSavingAnswer(true);
      try {
        await media.stopRecording();
        const activeTurn = activeTurnRef.current;
        if (!activeTurn) return;
        const result = await window.jobuhan.practice.endAnswer(activeTurn.sessionId, activeTurn.turnId, manualAnswer?.trim());
        if (!result.ok) {
          setAnswerNeedsSave(true);
          throw new Error(result.error.message);
        }
        activeTurnRef.current = null;
        setAnswerNeedsSave(false);
        setAnswerSaved(true);
        manualEditRef.current = false;
        transcriptRef.current = result.data.answerText;
        setTranscript(result.data.answerText);
        setAnswer(result.data.answerText);
        setPartial("");
      } catch (error) {
        if (activeTurnRef.current) setAnswerNeedsSave(true);
        throw error;
      } finally {
        // 続けて録るときはマイクを握ったままにする。離すと取り直しの間が空く。
        if (isSolo && !keepMedia) media.releaseMedia();
        setSavingAnswer(false);
      }
    })();
    stopAnswerPromiseRef.current = stopping;
    try { await stopping; }
    finally { stopAnswerPromiseRef.current = null; }
  }, [isSolo, media.releaseMedia, media.stopRecording, setAnswer]);

  const acceptPartnerQuestion = useCallback(async (questionText: string) => {
    if (isSolo || questionSource !== "partner") throw new Error("この練習では相手からの質問を受け付けていません。");
    if (startingAnswerRef.current || recording) throw new Error("回答を保存してから次の質問を送ってください。");
    const currentSessionId = sessionIdRef.current;
    if (!currentSessionId) throw new Error("練習の準備ができていません。");
    const result = await window.jobuhan.practice.partnerQuestion(currentSessionId, questionText);
    if (!result.ok) throw new Error(result.error.message);
    setPartnerPrompt(result.data);
    turnIdRef.current = result.data.turnId;
    setHasActiveQuestion(true);
    setAnswerSaved(false);
    setAnswerNeedsSave(false);
    transcriptRef.current = "";
    setTranscript("");
    setPartial("");
    setMetrics(null);
    setSpeechError("");
    setAcknowledgement("");
    manualEditRef.current = false;
    setAnswer("");
    return result.data;
  }, [isSolo, questionSource, recording, setAnswer]);

  const saveTypedAnswer = useCallback(async () => {
    const text = transcript.trim();
    if (!text && !manualEditRef.current) throw new Error("回答を入力するか、録音してから次へ進んでください。");
    const currentSessionId = sessionIdRef.current;
    const currentTurnId = turnIdRef.current;
    if (!currentSessionId || currentTurnId === null) throw new Error("保存する質問が見つかりません。");
    if (!activeTurnRef.current) activeTurnRef.current = { sessionId: currentSessionId, turnId: currentTurnId };
    await stopAnswer(text);
  }, [stopAnswer, transcript]);

  const goNext = async () => {
    if (actionBusy) return;
    if (startingAnswerRef.current) { notify("マイクの準備が終わってから操作してください。"); return; }
    setActionBusy(true);
    try {
      const partnerQuestionMode = questionSource === "partner" && !isSolo;
      // 止めずに次へ進むなら、マイクを握ったまま質問を切り替える。
      const keepRecording = isSolo && keepRecordingRef.current;
      let partnerAnswerSaved = answerSaved;
      if (partnerQuestionMode && !hasActiveQuestion) {
        notify("面接相手から質問が届くまでお待ちください。");
        return;
      }
      if (recordingRef.current || answerNeedsSave) {
        await stopAnswer(manualEditRef.current ? transcript : undefined, keepRecording);
        if (partnerQuestionMode) partnerAnswerSaved = true;
      } else if (partnerQuestionMode && !partnerAnswerSaved) {
        await saveTypedAnswer();
        partnerAnswerSaved = true;
      } else if (manualEditRef.current && !answerSaved) {
        await saveTypedAnswer();
      }
      if (partnerQuestionMode) {
        if (!partnerAnswerSaved) {
          notify("回答を録音して保存してから、次の質問へ進んでください。");
          return;
        }
        setPartnerPrompt(null);
        turnIdRef.current = null;
        setHasActiveQuestion(false);
        setAnswerSaved(false);
        transcriptRef.current = "";
        setTranscript("");
        setPartial("");
        setMetrics(null);
        setAcknowledgement("");
        setAnswer("");
        manualEditRef.current = false;
        return;
      }
      const currentSessionId = sessionIdRef.current;
      if (!currentSessionId) throw new Error("練習を開始できませんでした。");
      const result = await window.jobuhan.practice.next(currentSessionId);
      if (!result.ok) throw new Error(result.error.message);
      if (result.data.done) {
        sessionIdRef.current = null;
        keepRecordingRef.current = false;
        if (mountedRef.current) setSessionId(null);
        await media.stopRecording();
        if (isSolo) media.releaseMedia();
        if (!mountedRef.current) return;
        finish(currentSessionId);
        return;
      }
      setPrompt(result.data.prompt);
      setHasActiveQuestion(true);
      setAnswerSaved(false);
      setAnswerNeedsSave(false);
      turnIdRef.current = result.data.prompt.turnId;
      activeTurnRef.current = null;
      setTranscript("");
      transcriptRef.current = "";
      setPartial("");
      setAnswer("");
      setQuestion(question + 1);
      setAcknowledgement("");
      if (keepRecording) {
        try {
          await startAnswer(media.stream ?? undefined);
        } catch (error) {
          // 続けられなかったときは握ったマイクを離す。押せば録り直せる。
          keepRecordingRef.current = false;
          media.releaseMedia();
          notify(error instanceof Error ? error.message : "録音を続けられませんでした。もう一度録音を開始してください。");
        }
      }
    } catch (error) { notify(error instanceof Error ? error.message : "次の質問を表示できませんでした。"); }
    finally { setActionBusy(false); }
  };

  const finishPractice = async () => {
    if (actionBusy) return;
    if (savingAnswer) { notify("回答の保存が終わってから練習を終了してください。"); return; }
    if (startingAnswerRef.current) { notify("マイクの準備が終わってから操作してください。"); return; }
    setActionBusy(true);
    try {
      keepRecordingRef.current = false;
      if (recordingRef.current || answerNeedsSave) {
        await stopAnswer(manualEditRef.current ? transcript : undefined);
        if (!mountedRef.current) return;
      } else if (hasActiveQuestion && !answerSaved && manualEditRef.current) {
        await saveTypedAnswer();
        if (!mountedRef.current) return;
      }
      const currentSessionId = sessionIdRef.current;
      if (!currentSessionId) throw new Error("練習の準備ができていません。画面を開き直してください。");
      const finishOperation = window.jobuhan.practice.finish(currentSessionId, true).then((result) => {
        if (!result.ok) throw new Error(result.error.message);
        sessionIdRef.current = null;
        if (mountedRef.current) setSessionId(null);
      });
      finishPromiseRef.current = finishOperation;
      await finishOperation;
      if (!mountedRef.current) return;
      finish(currentSessionId);
    } catch (error) { if (mountedRef.current) notifyRef.current(error instanceof Error ? error.message : "練習を終了できませんでした。"); }
    finally { if (mountedRef.current) setActionBusy(false); }
  };

  const activeQuestionSource: QuestionSource = isSolo ? "app" : questionSource;
  const currentQuestion = activeQuestionSource === "partner"
    ? partnerPrompt?.questionText ?? "面接相手から質問が届くまでお待ちください。"
    : prompt?.question.text ?? questions[question % questions.length];
  const currentQuestionIndex = activeQuestionSource === "partner"
    ? partnerPrompt?.seq ?? 0
    : prompt?.seq ?? question + 1;
  const canAdvance = !loadingSession && !actionBusy && !startingAnswer
    && !(activeQuestionSource === "partner" && !hasActiveQuestion);

  // 押せる「次の質問」は常に最新のものを使う。毎回の描画で作り直されるため。
  const goNextRef = useRef(goNext);
  useEffect(() => { goNextRef.current = goNext; });

  // 矢印キーでも次の質問へ。マウスへ手を伸ばすと、話すのが一度途切れる。
  useEffect(() => {
    if (!canAdvance) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "ArrowRight" && event.key !== "ArrowDown") return;
      if (event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return;
      // 回答を打っている最中に質問が飛ばないようにする。
      const target = event.target;
      if (target instanceof Element && target.closest("input, textarea, select, [contenteditable='true']")) return;
      event.preventDefault();
      void goNextRef.current();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [canAdvance]);

  const displayTranscript = transcript + partial;
  const isRecorderRecording = recording && media.recorderState === "recording";
  const isRecorderPaused = recording && media.recorderState === "paused";
  const recorderStatus = isRecorderPaused ? "一時停止中" : isRecorderRecording ? "録音中" : recording ? "録音準備中" : "録音待機中";
  const recorderDot = isRecorderRecording ? "is-recording" : recording ? "" : "is-idle";
  return <section className={"practice-view" + (isSolo ? "" : " practice-view-partner")}>
    <header className="page-heading practice-heading"><h1>{isSolo ? "一人で面接練習" : "誰かと面接練習"}</h1>
      <p>{isSolo ? "質問カードを見ながら答えてみましょう。回答は練習ログに保存されます。" : activeQuestionSource === "partner" ? "面接相手が送る質問に答えます。回答を保存すると、次の質問を送れるようになります。" : "面接相手と対話しながら練習しましょう。"}</p>
    </header>
    {isSolo ? <section className="practice-canvas" aria-label="面接官と質問"><div className="canvas-inner solo-interviewer">
      <div className="question-card"><span>{loadingSession ? "練習を準備中" : `質問 ${currentQuestionIndex} / ${prompt?.totalQuestions ?? 5}`}</span><strong>{currentQuestion}</strong></div>
      <svg className="interviewer-avatar" viewBox="0 0 120 150" role="img" aria-label="面接官">
        <circle cx="60" cy="38" r="19" fill="none" stroke="currentColor" strokeWidth="5" />
        <path d="M27 126c2-39 14-62 33-62s31 23 33 62" fill="none" stroke="currentColor" strokeWidth="5" strokeLinecap="round" />
      </svg>
    </div></section> : <section className="practice-canvas partner-practice-canvas" aria-label="面接相手との映像">
      <HostRtcPanel question={currentQuestion} questionIndex={currentQuestionIndex} questionSource={activeQuestionSource} questionReady={hasActiveQuestion} shouldAutoStartRecording={hasActiveQuestion && !answerSaved && !answerNeedsSave && !manualEditRef.current} canStartCall={!actionBusy && !recording && !startingAnswer && !savingAnswer && !answerNeedsSave && !(manualEditRef.current && !answerSaved)} stream={media.stream} acquireMedia={media.acquireMedia} startRecording={startAnswer} stopRecording={() => stopAnswer(manualEditRef.current ? transcriptRef.current : undefined)} releaseMedia={media.releaseMedia} onAcknowledgement={setAcknowledgement} onPartnerQuestion={acceptPartnerQuestion} />
    </section>}
    <section className="transcript-card" aria-labelledby="transcript-title">
      <div className="transcript-header"><div className="transcript-title"><Image name="transcript-document.svg" /><h2 id="transcript-title">あなたの回答（リアルタイム文字起こし）</h2></div>
        <div className="record-status"><span className={"status-dot " + recorderDot} /><span>{recorderStatus}</span><time>{String(Math.floor(elapsed / 60)).padStart(2, "0")}:{String(elapsed % 60).padStart(2, "0")}</time></div>
      </div>
      <MicLevelMeter stream={media.stream} active={isRecorderRecording} paused={isRecorderPaused} />
      <div className="transcript-panel"><Image name="waveform.svg" className="waveform" /><textarea aria-label="あなたの回答" readOnly={savingAnswer || actionBusy || !hasActiveQuestion} maxLength={ANSWER_TEXT_MAX_LENGTH} placeholder={recording ? "話した内容を認識しています…" : "録音を開始すると文字起こしが表示されます。ここに直接入力することもできます。"} value={displayTranscript} onChange={(event) => { const value = event.currentTarget.value; transcriptRef.current = value; setTranscript(value); setPartial(""); setAnswer(value); if (hasActiveQuestion) { manualEditRef.current = true; setAnswerSaved(false); setAnswerNeedsSave(false); } }} /></div>
      <div className="transcript-live-meta" aria-live="polite">{metrics && <span>話速 {metrics.wpm ?? "—"} 字/分 · フィラー {metrics.fillerCount}回</span>}{acknowledgement && <span>相手の相づち: {acknowledgement}</span>}{speechError && <span className="rtc-error">{speechError}</span>}</div>
      <div className="practice-controls">
        {!recording ? <button className="control-button control-primary" type="button" disabled={loadingSession || actionBusy || startingAnswer || savingAnswer || sessionId === null || !hasActiveQuestion} onClick={() => void (answerNeedsSave ? stopAnswer(manualEditRef.current ? transcript : undefined) : manualEditRef.current && !answerSaved ? saveTypedAnswer() : startAnswer()).catch((error: unknown) => notify(error instanceof Error ? error.message : "回答を保存または録音できませんでした。"))}><span className="record-icon"><i /></span>{savingAnswer ? "保存中…" : startingAnswer ? "準備中…" : answerNeedsSave ? "回答を保存し直す" : manualEditRef.current && !answerSaved ? "回答を保存" : answerSaved ? "回答を録り直す" : "録音を開始"}</button> : <button className="control-button control-primary recording-stop" type="button" disabled={savingAnswer} onClick={() => void stopAnswer(manualEditRef.current ? transcript : undefined).catch((error: unknown) => notify(error instanceof Error ? error.message : "録音を停止できませんでした。"))}><span className="record-icon"><i /></span>{savingAnswer ? "保存中…" : "録音を停止"}</button>}
        <button className="control-button" type="button" disabled={!recording} onClick={() => media.recorderState === "paused" ? media.resumeRecording() : media.pauseRecording()}><Image name="pause.svg" />{media.recorderState === "paused" ? "再開" : "一時停止"}</button>
        <button className="control-button control-next" type="button" disabled={!canAdvance} onClick={() => void goNext()}><Image name="next.svg" />{activeQuestionSource === "partner" ? "次の質問を待つ" : "次の質問"}</button>
        <button className="control-button" type="button" disabled={loadingSession || actionBusy || startingAnswer || savingAnswer} onClick={() => void finishPractice()}><Image name="end.svg" />練習を終了</button>
      </div>
      <p style={{ margin: "6px 0 0", color: "var(--muted)", fontSize: 11, lineHeight: 1.6 }}>
        {isSolo ? "録音は、止めるか最後まで終えるまで続きます。→ キーでも次の質問へ進めます。" : "→ キーでも次の質問へ進めます。"}
      </p>
      {answerNeedsSave && <p className="capture-error" role="alert">回答を保存できませんでした。録音し直さず、「回答を保存し直す」を押してください。</p>}
    </section>
    <div className="practice-actions">
      <button className="action-card" type="button" onClick={hint}><span className="action-icon help-icon">？</span><span><strong>ヒントを見る</strong><small>覚えておきたいこと・ESの要点</small></span></button>
      <button className="action-card summary-action" type="button" onClick={() => void finishPractice()} disabled={loadingSession || actionBusy || startingAnswer || savingAnswer || sessionId === null}><span className="action-icon summary-icon"><i /><i /><i /></span><span><strong>要約・振り返り</strong><small>回答内容を保存して振り返る</small></span></button>
    </div>
  </section>;
}

