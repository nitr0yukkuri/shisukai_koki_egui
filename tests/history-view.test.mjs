import assert from "node:assert/strict";
import test from "node:test";
import { summariseSpeaking, toTranscript } from "../src/app/history-view.ts";

const turn = (values = {}) => ({
  id: 1, questionText: "質問", answerText: "", utterances: [],
  charCount: null, speakingMs: null, wpm: null, fillerCount: 0,
  ...values,
});

test("相手の質問は重複せず、その後の発言と回答を順に表示する", () => {
  const detail = { turns: [turn({
    answerText: "回答",
    utterances: [
      { id: 1, speaker: "partner", text: "質問" },
      { id: 2, speaker: "partner", text: "詳しく教えてください" },
      { id: 3, speaker: "user", text: "回答" },
    ],
  })] };
  assert.deepEqual(toTranscript(detail).map(({ speaker, text }) => [speaker, text]), [
    ["interviewer", "質問"], ["interviewer", "詳しく教えてください"], ["you", "回答"],
  ]);
});

test("相手の発言だけが残る場合も回答文を落とさない", () => {
  const detail = { turns: [turn({ answerText: "手入力の回答", utterances: [{ id: 1, speaker: "partner", text: "質問" }] })] };
  assert.deepEqual(toTranscript(detail).map((line) => line.text), ["質問", "手入力の回答"]);
});

test("話速は測定可能な回答だけを使い、手入力や短い回答を混ぜない", () => {
  const summary = summariseSpeaking([
    turn({ answerText: "録音", charCount: 100, speakingMs: 30000, wpm: 200 }),
    turn({ answerText: "手入力", charCount: 100 }),
    turn({ answerText: "短い", charCount: 30, speakingMs: 2000 }),
  ]);
  assert.equal(summary.answered, 3);
  assert.equal(summary.charCount, 230);
  assert.equal(summary.wpm, 200);
  assert.equal(summariseSpeaking([turn({ answerText: "短い", charCount: 30, speakingMs: 2000 })]).wpm, null);
});

test("空の確定回答と音声認識失敗によるスキップを区別する", () => {
  const detail = { turns: [
    turn({ id: 1, status: "answered" }),
    turn({ id: 2, status: "skipped", sttStatus: "failed" }),
    turn({ id: 3, status: "asked" }),
  ] };
  assert.deepEqual(toTranscript(detail).filter((line) => line.speaker === "you").map((line) => line.text), ["（無回答）", "（スキップ）"]);
});
