import { useEffect, useState } from "react";

import {
  formatDateTime,
  modeLabel,
  summariseSpeaking,
  toTranscript,
} from "../app/history-view";
import type { JobuhanBridge } from "../shared/bridge";
import type { SessionDetail } from "../shared/types";

function bridge(): JobuhanBridge | null {
  return (window as Window & { jobuhan?: JobuhanBridge }).jobuhan ?? null;
}

export function ReportPage({ sessionId, onDeleted }: {
  sessionId: number;
  /** この練習を消したあとに呼ぶ。一覧へ戻るために使う。 */
  onDeleted: () => void;
}) {
  const [detail, setDetail] = useState<SessionDetail | null>(null);
  const [error, setError] = useState("");
  /** 削除は戻せないので、一度確かめてから消す(FR-29)。 */
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const remove = async () => {
    const api = bridge();
    if (!api) return;
    setDeleting(true);
    const result = await api.history.delete(sessionId);
    setDeleting(false);
    if (!result.ok) {
      setConfirming(false);
      setError(result.error.message);
      return;
    }
    onDeleted();
  };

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

    <p role="note">音声認識は開発中です。録音の結果には、実際の発話ではないテスト用の固定文が含まれる場合があります。</p>

    <article className="report-card metrics-card" style={{ height: "auto", marginTop: 16 }}>
      <h2>回答の記録</h2>
      <div className="metric-grid">
        <div className="metric-tile">
          <strong>回答した質問</strong>
          <span className="metric-tag">{speaking.answered} 問</span>
          <p>回答欄に記録された内容の件数です。</p>
        </div>
        <div className="metric-tile">
          <strong>話す速さ</strong>
          <span className="metric-tag">表示していません</span>
          <p>音声認識の精度を確認できるまで表示しません。</p>
        </div>
        <div className="metric-tile">
          <strong>言い淀み</strong>
          <span className="metric-tag">表示していません</span>
          <p>音声認識の精度を確認できるまで表示しません。</p>
        </div>
      </div>
    </article>

    <article className="report-card speech-card" style={{ height: "auto", marginTop: 16 }}>
      <div className="speech-header"><h2>質問と回答の記録</h2></div>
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

    {/*
      この練習を消す(FR-29)。消すと会話も話し方の記録も戻せないので、
      中身を見られるこの画面に置き、一度確かめてから実行する。
    */}
    <article className="report-card" style={{ marginTop: 16, padding: "14px 17px", display: "grid", gap: 10 }}>
      <h2 style={{ margin: 0, color: "#18392c", fontSize: 14, fontWeight: 700 }}>この練習を消す</h2>
      {confirming
        ? <>
          <p style={{ margin: 0, color: "#8d3326", fontSize: 12, lineHeight: 1.7 }}>
            この練習の会話と話し方の記録を消します。<strong>消すと元に戻せません。</strong>
          </p>
          <div style={{ display: "flex", gap: 10 }}>
            <button type="button" className="setting-button" disabled={deleting} onClick={() => setConfirming(false)}>やめる</button>
            <button
              type="button"
              className="setting-button"
              disabled={deleting}
              style={{ borderColor: "#e7c3bd", background: "#fdf1ef", color: "#8d3326", fontWeight: 700 }}
              onClick={() => void remove()}
            >{deleting ? "消しています…" : "消す"}</button>
          </div>
        </>
        : <>
          <p style={{ margin: 0, color: "var(--muted)", fontSize: 12, lineHeight: 1.7 }}>
            消した内容は、保存ファイルからも読めなくなります。
          </p>
          <div><button type="button" className="setting-button" onClick={() => setConfirming(true)}>この練習を削除</button></div>
        </>}
    </article>

    {/* 元の指定は画面下に貼り付ける絶対配置。会話が伸びると重なるので、流れの中に置く。 */}
    <p className="report-disclaimer" style={{ position: "static", margin: "14px 0 0", textAlign: "right" }}>
      点数づけや助言はまだありません。
      練習の合否、適性、人格を判定するものではありません。
    </p>
  </section>;
}
