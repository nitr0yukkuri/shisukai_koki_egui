/**
 * マイクが拾っている音を、そのまま波形で見せる。
 *
 * 静かなときは平らな線、声が入ると波打つ。録音した音が本当に入っているかを、
 * 利用者がその場で確かめられるようにするためのもの。
 *
 * 録音に使っている MediaStream をそのまま受け取り、波の形を読むだけ。
 * 音はどこにも送らないし、保存もしない。useAudioCapture 側には手を入れていない。
 *
 * 描き直しは canvas へ直接行う。React の再描画を毎フレーム起こさないため、
 * 文字起こし欄や操作ボタンの描き直しを巻き込まない。
 *
 * 見た目の指定はこのファイルの中に持たせてある。styles.css は面接練習画面の
 * レイアウトで触る場所が多いので、取り合わないようにするため。
 */
import { useEffect, useRef, useState } from "react";

/** 波形の高さ(CSSピクセル)。 */
const HEIGHT = 32;

/** 横に並べる点の数。多いほど細かいが、声の波が見えれば足りる。 */
const POINTS = 180;

/**
 * 波の高さを合わせるための倍率。
 * ふつうに話したときの波(およそ 0.1〜0.3)が、枠の上下いっぱいまで届くようにする。
 */
const LEVEL_GAIN = 2.8;

/** これ以下は「音が入っていない」とみなす。 */
const SILENCE = 0.02;

const LINE_QUIET = "#c3d2c8";
const LINE_LIVE = "#1e7149";

export function MicLevelMeter({ stream, active }: {
  /** 録音に使っている音声の流れ。無いときは null。 */
  stream: MediaStream | null;
  /** 録音中だけ動かす。 */
  active: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [hearing, setHearing] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    let width = 0;
    const fitToWidth = () => {
      const ratio = window.devicePixelRatio || 1;
      width = Math.max(1, Math.round(canvas.clientWidth));
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(HEIGHT * ratio);
      canvas.getContext("2d")?.setTransform(ratio, 0, 0, ratio, 0, 0);
    };
    fitToWidth();
    const resize = new ResizeObserver(fitToWidth);
    resize.observe(canvas);

    // 音の経路。録音とは別で、音はどこへも流れない。
    let context: AudioContext | undefined;
    let analyser: AnalyserNode | undefined;
    // 型引数を省くと ArrayBufferLike になり、getFloatTimeDomainData が受け取れない。
    let samples: Float32Array<ArrayBuffer> | undefined;
    const canListen = active && stream !== null && stream.getAudioTracks().length > 0;
    if (canListen && typeof AudioContext !== "undefined") {
      context = new AudioContext();
      if (context.state === "suspended") {
        void context.resume();
      }
      analyser = context.createAnalyser();
      analyser.fftSize = 2048;
      context.createMediaStreamSource(stream).connect(analyser);
      samples = new Float32Array(analyser.fftSize);
    }

    let frame = 0;
    let lastHearing = false;

    const draw = () => {
      frame = window.requestAnimationFrame(draw);
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      const middle = HEIGHT / 2;
      const reach = middle - 1;
      ctx.clearRect(0, 0, width, HEIGHT);

      let peak = 0;
      if (analyser && samples) {
        analyser.getFloatTimeDomainData(samples);
        for (const value of samples) {
          const height = Math.abs(value);
          if (height > peak) peak = height;
        }
      }

      const live = peak >= SILENCE;
      if (live !== lastHearing) {
        lastHearing = live;
        setHearing(live);
      }

      ctx.beginPath();
      ctx.lineWidth = 1.6;
      ctx.lineJoin = "round";
      ctx.strokeStyle = live ? LINE_LIVE : LINE_QUIET;

      if (!analyser || !samples) {
        // 録音していないときは平らな線。
        ctx.moveTo(0, middle);
        ctx.lineTo(width, middle);
      } else {
        // 波形を間引いて描く。静かなら値が0に近いので、そのまま平らな線になる。
        const step = samples.length / POINTS;
        for (let index = 0; index < POINTS; index += 1) {
          const value = samples[Math.floor(index * step)] * LEVEL_GAIN;
          const x = (index / (POINTS - 1)) * width;
          const y = middle - Math.max(-1, Math.min(1, value)) * reach;
          if (index === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
      }
      ctx.stroke();
    };
    draw();

    return () => {
      window.cancelAnimationFrame(frame);
      resize.disconnect();
      void context?.close().catch(() => {
        // 閉じられなくても録音や保存には影響しない。
      });
    };
  }, [active, stream]);

  const label = !active ? "録音待機中" : hearing ? "声を拾っています" : "音が入っていません";

  return <div className="mic-level-meter" style={{ display: "flex", alignItems: "center", gap: 12, margin: "0 0 8px" }}>
    <canvas
      ref={canvasRef}
      role="img"
      aria-label={active ? (hearing ? "マイクが音を拾っています" : "音が入っていません") : "録音していません"}
      style={{ flex: "1 1 auto", width: "100%", height: HEIGHT, display: "block" }}
    />
    <span style={{ flex: "0 0 auto", color: hearing ? LINE_LIVE : "#607668", fontSize: 11, fontWeight: 700, whiteSpace: "nowrap" }}>
      {label}
    </span>
  </div>;
}
