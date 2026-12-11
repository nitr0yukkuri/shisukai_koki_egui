import { useEffect, useState } from "react";

import { formatDateTime, modeLabel, toTranscript } from "../app/history-view";
import type { ReportTab } from "../app/types";
import type { JobuhanBridge } from "../shared/bridge";
import type { SessionDetail } from "../shared/types";

function bridge(): JobuhanBridge | null {
  return (window as Window & { jobuhan?: JobuhanBridge }).jobuhan ?? null;
}

const reportTabs: readonly [ReportTab, string][] = [
  ["all", "すべて"],
  ["questions", "質問だけ"],
  ["answers", "回答だけ"],
];

export function ReportPage({ sessionId, tab, setTab, onDeleted }: {
  sessionId: number;
  tab: ReportTab;
  setTab: (value: ReportTab) => void;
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

  const transcript = toTranscript(detail);
  const turns = detail.turns;
  const totalTurns = turns.length;
  const answeredCount = turns.filter((turn) => turn.status === "answered" && turn.answerText.trim() !== "").length;
  const unansweredCount = turns.filter((turn) => turn.status === "answered" && turn.answerText.trim() === "").length;
  const skippedCount = turns.filter((turn) => turn.status === "skipped").length;
  const unfinishedCount = turns.filter((turn) => turn.status === "asked" || turn.status === "answering").length;
  const answerCharacters = turns.reduce((sum, turn) => sum + [...turn.answerText].length, 0);
  const completion = totalTurns === 0 ? 0 : answeredCount / totalTurns;
  const circumference = 2 * Math.PI * 51.5;
  const visibleTranscript = transcript.filter((line) =>
    tab === "all" ||
    (tab === "questions" && line.speaker === "interviewer") ||
    (tab === "answers" && line.speaker === "you"),
  );
  const breakdown = [
    { label: "回答あり", value: answeredCount, attention: false },
    { label: "無回答", value: unansweredCount, attention: true },
    { label: "スキップ", value: skippedCount, attention: true },
    { label: "未完了", value: unfinishedCount, attention: true },
  ];

  return <section className="report-view">
    <header className="page-heading report-heading">
      <div>
        <h1>振り返りレポート</h1>
        <p>練習の記録を見返して、次の面接に活かしましょう。</p>
      </div>
      <div className="report-date">
        <span>{formatDateTime(detail.startedAt)}</span>
        <span>{modeLabel(detail.mode)}{detail.esSnapshot ? ` ・ ${detail.esSnapshot.name}` : ""}</span>
      </div>
    </header>

    <p className="report-source-note" role="note">
      音声認識は開発中です。録音の記録には、実際の発話ではないテスト用の固定文が含まれる場合があります。
    </p>

    <div className="report-top-grid">
      <article className="report-card overall-card">
        <h2>回答の記録</h2>
        <div
          className="completion-ring"
          role="img"
          aria-label={`回答あり ${answeredCount} 問 / 全 ${totalTurns} 問`}
        >
          <svg viewBox="0 0 112 112" aria-hidden="true">
            <circle className="completion-ring-background" cx="56" cy="56" r="56" />
            <circle className="completion-ring-track" cx="56" cy="56" r="51.5" />
            <circle
              className="completion-ring-progress"
              cx="56"
              cy="56"
              r="51.5"
              strokeDasharray={circumference}
              strokeDashoffset={circumference * (1 - completion)}
              transform="rotate(-90 56 56)"
            />
          </svg>
          <strong>{answeredCount}</strong>
          <small>/ {totalTurns} 問</small>
        </div>
        <div className="overall-message">
          <strong>{totalTurns === 0
            ? "質問の記録はありません"
            : answeredCount === totalTurns ? "すべて記録しました" : "回答の記録状況"}</strong>
          <p>{totalTurns === 0
            ? "この練習では、質問が記録されていません。"
            : "保存された回答の件数です。点数や面接の評価ではありません。"}</p>
        </div>
      </article>

      <article className="report-card breakdown-card">
        <h2>質問ごとの状態</h2>
        {totalTurns === 0
          ? <p className="transcript-empty">質問の記録がありません。</p>
          : breakdown.map((row) => (
            <div className="breakdown-row" key={row.label}>
              <span>{row.label}</span>
              <span className="breakdown-track">
                <i
                  className={row.attention ? "amber" : ""}
                  style={{ width: `${(row.value / totalTurns) * 100}%` }}
                />
              </span>
              <strong>{row.value}/{totalTurns}</strong>
            </div>
          ))}
      </article>
    </div>

    <div className="report-middle-grid">
      <article className="report-card metrics-card">
        <h2>回答と話し方の記録</h2>
        <div className="metric-grid">
          <div className="metric-tile">
            <strong>回答文の文字数</strong>
            <span className="metric-tag">{answerCharacters.toLocaleString("ja-JP")} 字</span>
            <p>保存された回答文の文字数です。</p>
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

      <article className="report-card feedback-card">
        <h2>振り返りポイント</h2>
        <div className="good-points">
          <strong>今回の記録</strong>
          <p>{answeredCount} 問分の回答が保存されています。</p>
        </div>
        <div className="next-points">
          <strong>自分で確認すること</strong>
          <p>
            {totalTurns === 0
              ? "この練習では、質問の記録がありません。"
              : totalTurns - answeredCount > 0
                ? `${totalTurns - answeredCount} 問は回答がありません。質問ごとの状態と会話ログを確認してください。`
                : "回答を読み返して、経験や具体例が伝わっているかご自身で確認してください。"}
          </p>
        </div>
      </article>
    </div>

    <article className="report-card speech-card">
      <div className="speech-header">
        <h2>発話内容の振り返り</h2>
        <div className="report-tabs" role="tablist" aria-label="会話ログの表示">
          {reportTabs.map(([value, label], index) => (
            <button
              id={"report-tab-" + value}
              aria-controls="report-tabpanel"
              tabIndex={tab === value ? 0 : -1}
              className={tab === value ? "active" : ""}
              key={value}
              type="button"
              role="tab"
              aria-selected={tab === value}
              onClick={() => setTab(value)}
              onKeyDown={(event) => {
                const key = event.key;
                if (key !== "ArrowLeft" && key !== "ArrowRight" && key !== "Home" && key !== "End") return;
                event.preventDefault();
                const nextIndex = key === "Home"
                  ? 0
                  : key === "End"
                    ? reportTabs.length - 1
                    : (index + (key === "ArrowRight" ? 1 : -1) + reportTabs.length) % reportTabs.length;
                const nextTab = reportTabs[nextIndex][0];
                setTab(nextTab);
                document.getElementById("report-tab-" + nextTab)?.focus();
              }}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <div className="transcript-rows" id="report-tabpanel" role="tabpanel" aria-labelledby={"report-tab-" + tab} tabIndex={0}>
        {visibleTranscript.length === 0
          ? <p className="transcript-empty">この表示に該当する会話はありません。</p>
          : visibleTranscript.map((line) => (
            <div className="transcript-row" key={line.key}>
              <span>{line.speaker === "interviewer" ? "質問" : "あなた"}</span>
              <p>{line.text}</p>
            </div>
          ))}
      </div>
    </article>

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
        : <div>
          <p style={{ margin: 0, color: "var(--muted)", fontSize: 12, lineHeight: 1.7 }}>
            消した内容は元に戻せません。保存されている会話と記録が削除されます。
          </p>
          <button type="button" className="setting-button" style={{ marginTop: 8 }} onClick={() => setConfirming(true)}>この練習を削除</button>
        </div>}
    </article>

    <p className="report-disclaimer" style={{ position: "static", margin: "14px 0 0", textAlign: "right" }}>
      自動の点数づけや助言はまだありません。練習の合否、適性、人格を判定するものではありません。
    </p>
  </section>;
}
