import { useEffect, useState } from "react";

import {
  formatDateTime,
  modeLabel,
  SPEED_LABELS,
  summariseSpeaking,
  toTranscript,
} from "../app/history-view";
import type { JobuhanBridge } from "../shared/bridge";
import type { SessionDetail } from "../shared/types";

function bridge(): JobuhanBridge | null {
  return (window as Window & { jobuhan?: JobuhanBridge }).jobuhan ?? null;
}

export function ReportPage({ sessionId }: { sessionId: number }) {
  const [detail, setDetail] = useState<SessionDetail | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    const api = bridge();
    if (!api) {
      setError("処理側に繋がっていません。");
      return;
    }
    let cancelled = false;
    setDetail(null);
    setError("");

    void api.history.get(sessionId).then((result) => {
      if (cancelled) return;
      if (result.ok) setDetail(result.data);
      else setError(result.error.message);
    });

    return () => { cancelled = true; };
  }, [sessionId]);

  if (error !== "") {
    return <section className="report-view">
      <header className="page-heading report-heading"><div><h1>振り返りレポート</h1></div></header>
      <p className="empty-history" role="alert">{error}</p>
    </section>;
  }

  if (!detail) {
    return <section className="report-view">
      <header className="page-heading report-heading"><div><h1>振り返りレポート</h1></div></header>
      <p className="empty-history">読み込んでいます…</p>
    </section>;
  }

  const speaking = summariseSpeaking(detail.turns);
  const transcript = toTranscript(detail);

  return <section className="report-view">
    <header className="page-heading report-heading">
      <div>
        <h1>振り返りレポート</h1>
        <p>話した内容を見返して、次の面接に活かしましょう。</p>
      </div>
      <div className="report-date">
        <span>{formatDateTime(detail.startedAt)}</span>
        <span>{modeLabel(detail.mode)}{detail.esSnapshot ? ` ・ ${detail.esSnapshot.name}` : ""}</span>
      </div>
    </header>

    <article className="report-card metrics-card">
      <h2>話し方の指標</h2>
      <div className="metric-grid">
        <div className="metric-tile">
          <strong>話した量</strong>
          <span className="metric-tag">{speaking.answered} 問</span>
          <p>{speaking.charCount}文字 ・ 約{speaking.speakingSeconds}秒 話しました。</p>
        </div>
        <div className="metric-tile">
          <strong>話す速さ</strong>
          <span className={"metric-tag" + (speaking.speed === "normal" ? "" : " amber-tag")}>
            {SPEED_LABELS[speaking.speed]}
          </span>
          <p>{speaking.wpm === null ? "録音がないため測れませんでした。" : `${speaking.wpm}文字/分。`}</p>
        </div>
        <div className="metric-tile">
          <strong>言い淀み</strong>
          <span className={"metric-tag" + (speaking.fillerCount > 0 ? " amber-tag" : "")}>
            {speaking.fillerCount} 回
          </span>
          <p>{speaking.fillerCount === 0 ? "気になる言い淀みはありませんでした。" : "「えー」「あのー」などが入りました。"}</p>
        </div>
      </div>
    </article>

    <article className="report-card speech-card">
      <div className="speech-header"><h2>話した内容</h2></div>
      <div className="transcript-rows" tabIndex={0}>
        {transcript.length === 0
          ? <div className="transcript-row"><p>この練習では、まだ何も話していません。</p></div>
          : transcript.map((line) => <div className="transcript-row transcript-full" key={line.key}>
            <span>{line.speaker === "interviewer" ? "質問" : "あなた"}</span>
            <p>{line.text}</p>
          </div>)}
      </div>
    </article>

    <p className="report-disclaimer">
      ここに出しているのは、録音から数えた話し方の記録です。点数づけや助言はまだありません。
      練習の合否、適性、人格を判定するものではありません。
    </p>
  </section>;
}
