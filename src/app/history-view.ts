/**
 * 履歴と振り返りの、画面で使う形。
 *
 * 処理側が返す SessionSummary / SessionDetail を、そのまま並べても読めないので、
 * 日付の表示や話し方の集計をここでまとめる。画面側はこの形だけを見る。
 */
import type { PracticeMode, SessionDetail, SpeedLabel, TurnRecord } from "../shared/types";

/** 画面に出すモード名。processing 側は solo / one_on_one で持っている。 */
export function modeLabel(mode: PracticeMode): string {
  return mode === "solo" ? "一人で練習" : "誰かと練習";
}

/** 話す速さの言い方。 */
export const SPEED_LABELS: Record<SpeedLabel, string> = {
  slow: "ゆっくり",
  normal: "ちょうどよい",
  fast: "やや速い",
  unmeasurable: "測れませんでした",
};

/** ISO の時刻を「2026年12月8日（月） 14:32」にする。 */
export function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const week = ["日", "月", "火", "水", "木", "金", "土"][date.getDay()];
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日（${week}） ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** 練習にかかった時間。終わっていなければ null。 */
export function durationMinutes(startedAt: string, endedAt: string | null): number | null {
  if (!endedAt) return null;
  const start = new Date(startedAt).getTime();
  const end = new Date(endedAt).getTime();
  if (Number.isNaN(start) || Number.isNaN(end) || end < start) return null;
  return Math.max(1, Math.round((end - start) / 60000));
}

export type SpeakingSummary = {
  /** 話した質問の数。 */
  answered: number;
  /** 合計の文字数。 */
  charCount: number;
  /** 話した長さ(秒)。 */
  speakingSeconds: number;
  /** 文字数と時間から出した平均の速さ。測れないときは null。 */
  wpm: number | null;
  /** 言い淀みの合計。 */
  fillerCount: number;
  /** 速さの言い方。 */
  speed: SpeedLabel;
};

/**
 * ターンごとの指標を、練習1回ぶんにまとめる。
 *
 * 速さはターンごとの平均ではなく、文字数と時間の合計から出す。
 * 短い回答が平均を引っ張らないようにするため。
 */
export function summariseSpeaking(turns: readonly TurnRecord[]): SpeakingSummary {
  const answered = turns.filter((turn) => turn.answerText.trim() !== "");
  const charCount = answered.reduce((sum, turn) => sum + (turn.charCount ?? turn.answerText.length), 0);
  const measurable = answered.filter((turn) => turn.wpm !== null && turn.speakingMs !== null && turn.speakingMs >= 3000 && turn.charCount !== null);
  const speakingMs = measurable.reduce((sum, turn) => sum + (turn.speakingMs ?? 0), 0);
  const spokenChars = measurable.reduce((sum, turn) => sum + (turn.charCount ?? 0), 0);
  const fillerCount = answered.reduce((sum, turn) => sum + turn.fillerCount, 0);
  const wpm = speakingMs > 0 ? Math.round((spokenChars / speakingMs) * 60000) : null;
  const speed: SpeedLabel = wpm === null ? "unmeasurable"
    : wpm < 240 ? "slow"
      : wpm > 360 ? "fast" : "normal";
  return {
    answered: answered.length,
    charCount,
    speakingSeconds: Math.round(speakingMs / 1000),
    wpm,
    fillerCount,
    speed,
  };
}

/** 会話ログの1行。質問と、それに対する回答を並べる。 */
export type TranscriptLine = {
  key: string;
  speaker: "interviewer" | "you";
  text: string;
};

/** 練習1回ぶんの会話を、話した順に並べる。 */
export function toTranscript(detail: SessionDetail): TranscriptLine[] {
  const lines: TranscriptLine[] = [];
  for (const turn of detail.turns) {
    const spoken = turn.utterances.filter((utterance) => utterance.text.trim() !== "");
    const first = spoken[0];
    const questionIsUtterance = first?.speaker === "partner" && first.text.trim() === turn.questionText.trim();
    if (turn.questionText.trim() !== "" && !questionIsUtterance) {
      lines.push({ key: `q-${turn.id}`, speaker: "interviewer", text: turn.questionText });
    }
    for (const utterance of spoken) {
      lines.push({
        key: `u-${utterance.id}`,
        speaker: utterance.speaker === "partner" ? "interviewer" : "you",
        text: utterance.text,
      });
    }
    if (!spoken.some((utterance) => utterance.speaker === "user") && turn.answerText.trim() !== "") {
      lines.push({ key: `a-${turn.id}`, speaker: "you", text: turn.answerText });
    } else if (!spoken.some((utterance) => utterance.speaker === "user") && (turn.status === "answered" || turn.status === "skipped")) {
      lines.push({ key: `a-${turn.id}`, speaker: "you", text: turn.status === "skipped" ? "（スキップ）" : "（無回答）" });
    }
  }
  return lines;
}
