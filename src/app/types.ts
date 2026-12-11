import type { QuestionSource } from "../shared/types";

export type Screen = "home" | "solo" | "partner" | "history" | "report" | "settings";
export type NavScreen = Exclude<Screen, "report">;
export type ReportTab = "all" | "questions" | "answers";
export type Mode = "solo" | "partner";
export type IconName = "home" | "user" | "users" | "chart" | "settings" | "speaker" | "microphone" | "palette" | "account" | "profile" | "bell" | "close";
export type NavigationEntry = {
  screen: Screen;
  questionSource?: QuestionSource;
  /** 振り返りで見ている練習。中身は開いたときに処理側から取り直す。 */
  report?: { sessionId: number; tab?: ReportTab };
};
export type Profile = { name: string; bio: string };
