import { durationMinutes, formatDateTime, modeLabel } from "../app/history-view";
import { Image } from "../components/Image";
import type { SessionSummary } from "../shared/types";

export function HistoryPage({ sessions, loading, error, newest, setNewest, open, reload }: {
  sessions: readonly SessionSummary[];
  loading: boolean;
  error: string;
  newest: boolean;
  setNewest: (value: boolean) => void;
  open: (sessionId: number) => void;
  reload: () => void;
}) {
  // 処理側は新しい順で返す。古い順は並べ替えるだけ。
  const ordered = newest ? sessions : [...sessions].reverse();

  return <section className="history-view">
    <header className="page-heading history-heading">
      <h1>振り返り履歴</h1>
      <p>これまでの練習を見返して、次の面接に活かしましょう。</p>
    </header>

    <div className="history-toolbar">
      <div className="history-meta">
        <button className="sort-button" type="button" onClick={() => setNewest(!newest)}>
          <Image name="history-sort.svg" />{newest ? "日付の新しい順" : "日付の古い順"}
        </button>
        <span>全 {ordered.length} 件</span>
      </div>
      <button className="sort-button" type="button" onClick={reload}>読み込み直す</button>
    </div>

    {error !== "" && <p className="empty-history" role="alert">{error}</p>}

    <div className="history-list">
      {ordered.map((session, index) => {
        const minutes = durationMinutes(session.startedAt, session.endedAt);
        return <button
          className={"history-record" + (index === 0 ? " featured" : "")}
          key={session.id}
          type="button"
          onClick={() => open(session.id)}
        >
          <span className="record-person">
            <time>{formatDateTime(session.startedAt)}</time>
            <span className="record-partner">
              <span className="partner-avatar">{session.mode === "solo" ? "一" : "対"}</span>
              <span><strong>{modeLabel(session.mode)}</strong></span>
            </span>
          </span>

          <span className="record-answer">
            <small>使ったES</small>
            <strong>{session.esSetName ?? "ESを使っていません"}</strong>
            <span className="answer-log-label"><Image name="history-log.svg" />回答ログ</span>
            <span className="answer-excerpt">
              {session.answeredCount} / {session.turnCount} 問を確定（無回答を含む）
              {minutes !== null && ` ・ ${minutes}分`}
              {session.status === "interrupted" && " ・ 途中で終わっています"}
            </span>
          </span>

          <span className="record-score">
            <small>評価</small>
            {session.totalScore === null
              ? <span><strong>—</strong><small>まだありません</small></span>
              : <>
                <span><strong>{session.totalScore}</strong><small>/ 100 点</small></span>
                <span className="score-track"><i style={{ width: session.totalScore + "%" }} /></span>
              </>}
            <b>詳細を見る →</b>
          </span>
        </button>;
      })}

      {ordered.length === 0 && error === "" && <p className="empty-history">
        {loading ? "読み込んでいます…" : "練習ログはまだありません。"}
      </p>}
    </div>
  </section>;
}
