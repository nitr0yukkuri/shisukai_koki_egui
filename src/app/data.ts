import type { Profile } from "./types";

/**
 * 練習画面の控えの質問。
 * 処理側が質問を返す前に出すためのもので、保存には使わない。
 */
export const questions = ["学生時代に力を入れたことは？", "あなたの強みを教えてください。", "志望動機を教えてください。"];

export const accentColors = [
  { label: "フォレスト", value: "#1e7149", image: "setting-swatch-forest.svg" },
  { label: "スカイ", value: "#438ce6", image: "setting-swatch-sky.svg" },
  { label: "ラベンダー", value: "#8062cf", image: "setting-swatch-lavender.svg" },
  { label: "サン", value: "#dca623", image: "setting-swatch-sun.svg" },
  { label: "コーラル", value: "#df5c4c", image: "setting-swatch-coral.svg" },
] as const;

export const defaultProfile: Profile = { name: "練習ユーザー", bio: "" };
