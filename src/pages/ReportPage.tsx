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

    {/*
      styles.css の .metrics-card は高さ198px固定で、2列組みの中に置く前提。
      ここでは1枚で縦に並べるので、高さと余白だけ上書きする。
    */}
    <article className="report-card metrics-card" style={{ height: "auto", marginTop: 16 }}>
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

    <article className="report-card speech-card" style={{ height: "auto", marginTop: 16 }}>
      <div className="speech-header"><h2>話した内容</h2></div>
      {/*
        既存の .transcript-row は「時刻＋本文」の作りで、話者と本文が縦に積まれてしまう。
        会話ログは話者を左に置いて、質問と回答が交互に読めるようにする。
        styles.css は他の人も触るので、ここでの見た目はこの中に持たせる。
      */}
      <div className="report-dialogue" tabIndex={0} style={{ display: "grid", gap: 6, marginTop: 14, maxHeight: 360, overflowY: "auto" }}>
        {transcript.length === 0
          ? <p style={{ margin: 0, padding: "18px 12px", color: "var(--muted)", fontSize: 12, textAlign: "center" }}>
            この練習では、まだ何も話していません。
          </p>
          : transcript.map((line) => {
            const asked = line.speaker === "interviewer";
            return <div
              key={line.key}
              style={{
                display: "grid",
                gridTemplateColumns: "58px minmax(0, 1fr)",
                gap: 10,
                alignItems: "start",
                padding: "9px 12px",
                border: "1px solid " + (asked ? "transparent" : "var(--border)"),
                borderRadius: 9,
                background: asked ? "var(--sage)" : "white",
              }}
            >
              <span style={{ color: asked ? "var(--accent)" : "var(--muted)", fontSize: 10, fontWeight: 700, lineHeight: "1.7" }}>
                {asked ? "質問" : "あなた"}
              </span>
              <p style={{ margin: 0, color: "#18392c", fontSize: 13, lineHeight: 1.7, whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
                {line.text}
              </p>
            </div>;
          })}
      </div>
    </article>

    {/* 元の指定は画面下に貼り付ける絶対配置。会話が伸びると重なるので、流れの中に置く。 */}
    <p className="report-disclaimer" style={{ position: "static", margin: "14px 0 0", textAlign: "right" }}>
      ここに出しているのは、録音から数えた話し方の記録です。点数づけや助言はまだありません。
      練習の合否、適性、人格を判定するものではありません。
    </p>
  </section>;
}
