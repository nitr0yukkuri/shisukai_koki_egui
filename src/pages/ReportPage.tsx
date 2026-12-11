import { useEffect, useState } from "react";

import { formatDateTime, modeLabel, toTranscript } from "../app/history-view";
import type { ReportTab } from "../app/types";
import type { JobuhanBridge } from "../shared/bridge";
import type { SessionDetail } from "../shared/types";

function bridge(): JobuhanBridge | null {
  return (window as Window & { jobuhan?: JobuhanBridge }).jobuhan ?? null;
}

const reportTabs: readonly [ReportTab, string][] = [
  ["all", "重要なポイント"],
  ["questions", "改善のヒント"],
  ["answers", "全体の書き起こし"],
];

const sampleReportRows: Record<"all" | "questions", { time: string; text: string }[]> = {
  all: [
    { time: "00:12", text: "私は、大学時代に長期インターンシップでWebサービスの企画に携わった経験から、ユーザーの課題を解決する仕事に強く興味を持ちました。" },
    { time: "00:28", text: "ユーザーインタビューを通じて改善を繰り返し、使いやすさが向上していく過程にやりがいを感じています。" },
    { time: "00:47", text: "この経験を活かして、ユーザーの声をもとにしたサービス改善に挑戦したいです。" },
  ],
  questions: [
    { time: "00:12", text: "最初に結論を置くと、聞き手が話の方向をつかみやすくなります。" },
    { time: "00:28", text: "取り組みの中で、自分が工夫した点を一つ具体的に挙げてみましょう。" },
    { time: "00:47", text: "経験と次に挑戦したいことを、ひと続きの説明にしてみましょう。" },
  ],
};

const sampleBreakdown = [
  ["結論の明確さ", 16],
  ["具体例の充実度", 15],
  ["話し方", 12],
  ["伝えた内容", 17],
  ["質問への答え方", 18],
] as const;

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
  const sampleScore = 78;
  const scoreCircumference = 2 * Math.PI * 51.5;
  const rows = tab === "answers" ? [] : sampleReportRows[tab];

  return <section className="report-view">
    <header className="page-heading report-heading">
      <div>
        <h1>振り返りレポート</h1>
        <p>練習ログを見返して、次の面接に活かしましょう。</p>
      </div>
      <div className="report-date">
        <span>{formatDateTime(detail.startedAt)}</span>
        <span>{modeLabel(detail.mode)}{detail.esSnapshot ? ` ・ ${detail.esSnapshot.name}` : ""}</span>
      </div>
    </header>

    <div className="report-top-grid">
      <article className="report-card overall-card">
        <h2>総合スコア（サンプル）</h2>
        <div
          className="score-ring"
          role="img"
          aria-label={`スコア ${sampleScore}点 / 100点`}
        >
          <svg viewBox="0 0 112 112" aria-hidden="true">
            <circle className="score-ring-background" cx="56" cy="56" r="56" />
            <circle className="score-ring-track" cx="56" cy="56" r="51.5" />
            <circle
              className="score-ring-progress"
              cx="56"
              cy="56"
              r="51.5"
              strokeDasharray={scoreCircumference}
              strokeDashoffset={scoreCircumference * (1 - sampleScore / 100)}
              transform="rotate(-90 56 56)"
            />
          </svg>
          <strong>{sampleScore}</strong>
          <small>/ 100</small>
        </div>
        <div className="overall-message">
          <strong>よくできています！</strong>
          <p>話した内容を振り返るための参考情報です。</p>
        </div>
      </article>

      <article className="report-card breakdown-card">
        <h2>振り返りの内訳（参考）</h2>
        {sampleBreakdown.map(([label, value], index) => (
          <div className="breakdown-row" key={label}>
            <span>{label}</span>
            <span className="breakdown-track">
              <i className={index === 2 ? "amber" : ""} style={{ width: `${(value / 20) * 100}%` }} />
            </span>
            <strong>{value}</strong>
          </div>
        ))}
      </article>
    </div>

    <div className="report-middle-grid">
      <article className="report-card metrics-card">
        <h2>話し方の指標（サンプル）</h2>
        <div className="metric-grid">
          <div className="metric-tile">
            <strong>話速</strong>
            <span className="metric-tag amber-tag">やや速め</span>
            <p>192文字/分。少し落ち着いて話すと伝わりやすくなります。</p>
          </div>
          <div className="metric-tile">
            <strong>フィラー</strong>
            <span className="metric-tag amber-tag">えー 3回</span>
            <p>「えー」「あのー」がありました。必要なら箇所を確認しましょう。</p>
          </div>
          <div className="metric-tile">
            <strong>無音</strong>
            <span className="metric-tag">2回</span>
            <p>適切な間の取り方。落ち着いて話せています。</p>
          </div>
        </div>
      </article>

      <article className="report-card feedback-card">
        <h2>振り返りポイント</h2>
        <div className="good-points">
          <strong>✓ 良かった点</strong>
          <p>経験を交えて説明できていました。自分の言葉で伝えられています。</p>
        </div>
        <div className="next-points">
          <strong>次回の確認ポイント</strong>
          <p>成果や数字を具体的に伝える / 経験と次の挑戦をつなげる</p>
        </div>
      </article>
    </div>

    <article className="report-card speech-card">
      <div className="speech-header">
        <h2>発話内容の振り返り</h2>
        <div className="report-tabs" role="tablist" aria-label="振り返り表示">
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
        {tab === "answers"
          ? transcript.length === 0
            ? <p className="transcript-empty">この練習に会話の記録はありません。</p>
            : transcript.map((line) => (
              <div className="transcript-row transcript-full" key={line.key}>
                <span>{line.speaker === "interviewer" ? "質問" : "あなた"}</span>
                <p>{line.text}</p>
              </div>
            ))
          : rows.map((row) => (
            <div className="transcript-row" key={row.time}>
              <time>{row.time}</time>
              <p>{row.text}</p>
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
      スコア・内訳・振り返りはサンプル表示です。録音にはテスト用の固定文が含まれる場合があります。練習の合否、適性、人格を判定するものではありません。
    </p>
  </section>;
}

