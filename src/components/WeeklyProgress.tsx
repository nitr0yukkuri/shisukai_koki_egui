/**
 * サイドバー下部の「今週の練習」。
 *
 * 面接練習は気が重く、続かない。やった分が目に入るようにして、
 * もう一回やろうと思える手がかりにする。
 *
 * 枠・葉・バー・補足文の見た目は styles.css に最初から用意されていた
 * (.weekly-progress / .progress-leaf / .progress-message / .progress-track /
 * .progress-caption)。ここはそれを使うだけで、styles.css には手を入れない。
 * 面接練習画面まわりは他の人も触るので、取り合わないようにするため。
 *
 * 葉の形は public/figma/home-progress-leaf.svg と同じものを、
 * 回数に応じて開いていく。数字より、育っているほうが伝わる。
 */
import { useEffect, useState } from "react";

import type { JobuhanBridge } from "../shared/bridge";
import type { SessionSummary } from "../shared/types";

/** 今週の目安。満たすと葉が開ききる。 */
const WEEKLY_GOAL = 5;

function bridge(): JobuhanBridge | null {
  return (window as Window & { jobuhan?: JobuhanBridge }).jobuhan ?? null;
}

/** その日が属する週(月曜はじまり)の、月曜0時を返す。 */
function weekStart(date: Date): number {
  const monday = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  // getDay() は日曜が0。月曜を週のはじめにするため、日曜だけ6日戻す。
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  return monday.getTime();
}

/** 1回でも答えた練習だけを数える。開いてすぐ閉じたものは含めない。 */
function practised(sessions: readonly SessionSummary[]): Date[] {
  return sessions
    .filter((session) => session.answeredCount > 0)
    .map((session) => new Date(session.startedAt))
    .filter((date) => !Number.isNaN(date.getTime()));
}

/** 今週から数えて、練習した週が何週続いているか。 */
function streak(dates: readonly Date[], thisWeek: number): number {
  const weeks = new Set(dates.map((date) => weekStart(date)));
  const span = 7 * 24 * 60 * 60 * 1000;
  let count = 0;
  // 今週がまだなら、先週から数える。続けている途中で0に見えないようにする。
  let cursor = weeks.has(thisWeek) ? thisWeek : thisWeek - span;
  while (weeks.has(cursor)) {
    count += 1;
    cursor -= span;
  }
  return count;
}

function Leaf({ stage }: { stage: 0 | 1 | 2 | 3 }) {
  return <svg
    className="progress-leaf"
    viewBox="0 0 17 21"
    fill="none"
    aria-hidden="true"
  >
    {/* 茎。最初からある。 */}
    <path d="M8.3 20.4C8.3 16 8.3 12 8.6 9.4" stroke="#58B676" strokeWidth="1.3" strokeLinecap="round" />
    {/* 下の葉。1回でも練習すると出る。 */}
    {stage >= 1 && <path
      d="M8.61 19.86C6.98 14.48 3.36 11.48 1.11 11.11C2.36 16.11 5.11 19.23 8.61 19.86Z"
      fill="#58B676"
      stroke="#58B676"
      strokeWidth="2.2"
      strokeLinejoin="round"
    />}
    {/* 上の葉。半分まで進むと開く。 */}
    {stage >= 2 && <path
      d="M7.36 19.86C5.36 13.61 7.73 6.86 14.86 1.11C17.11 8.61 15.73 14.48 7.36 19.86Z"
      fill="#8CC63F"
      stroke="#8CC63F"
      strokeWidth="2.2"
      strokeLinejoin="round"
    />}
    {/* 目安に届くと、もう一枚。 */}
    {stage >= 3 && <path
      d="M8.9 13.2C10.3 9.4 13.6 7.3 16.2 7.1C15.3 10.6 13.0 12.9 8.9 13.2Z"
      fill="#b7e07a"
      stroke="#b7e07a"
      strokeWidth="1.6"
      strokeLinejoin="round"
    />}
  </svg>;
}

export function WeeklyProgress({ refreshKey }: {
  /** 画面が変わるたびに数え直すための印。練習を終えた直後に反映させる。 */
  refreshKey: string;
}) {
  const [count, setCount] = useState<number | null>(null);
  const [weeks, setWeeks] = useState(0);

  useEffect(() => {
    const api = bridge();
    if (!api) return;
    let cancelled = false;

    void api.history.list().then((result) => {
      if (cancelled || !result.ok) return;
      const dates = practised(result.data);
      const thisWeek = weekStart(new Date());
      setCount(dates.filter((date) => weekStart(date) === thisWeek).length);
      setWeeks(streak(dates, thisWeek));
    });

    return () => { cancelled = true; };
  }, [refreshKey]);

  // 数える前は出さない。0回と見間違えないようにする。
  if (count === null) return null;

  const stage: 0 | 1 | 2 | 3 = count === 0 ? 0
    : count >= WEEKLY_GOAL ? 3
      : count * 2 >= WEEKLY_GOAL ? 2 : 1;
  const filled = Math.min(1, count / WEEKLY_GOAL);
  const left = WEEKLY_GOAL - count;

  const message = count === 0 ? "今週はまだ練習していません"
    : count >= WEEKLY_GOAL ? `今週 ${count}回。よく続いています`
      : `今週 ${count}回 練習しました`;

  const caption = count === 0 ? "1回でも話すと、ここが育ちます"
    : count >= WEEKLY_GOAL ? (weeks >= 2 ? `${weeks}週つづけています` : "今週の目安に届きました")
      : `あと${left}回で今週の目安`;

  return <section
    className="weekly-progress"
    aria-label={`今週の練習 ${count}回 / 目安${WEEKLY_GOAL}回`}
  >
    <Leaf stage={stage} />
    <p className="progress-message">{message}</p>
    <div className="progress-track" role="presentation">
      <span style={{ width: `${Math.round(filled * 100)}%` }} />
    </div>
    <p className="progress-caption">{caption}</p>
  </section>;
}
