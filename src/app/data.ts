import type { Profile } from "./types";

/**
 * 練習画面の控えの質問。
 * 処理側が質問を返す前に出すためのもので、保存には使わない。
 */
export const questions = ["学生時代に力を入れたことは？", "あなたの強みを教えてください。", "志望動機を教えてください。"];

export const defaultProfile: Profile = { name: "練習ユーザー", bio: "" };
