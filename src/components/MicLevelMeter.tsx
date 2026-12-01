/**
 * マイクが拾っている音を、そのまま波形で見せる。
 *
 * 静かなときは平らな線、音が入ると波打つ。録音した音が本当に入っているかを、
 * 利用者がその場で確かめられるようにするためのもの。
 *
 * 録音に使っている MediaStream をそのまま受け取り、波の形を読むだけ。
 * 音はどこにも送らないし、保存もしない。useAudioCapture 側には手を入れていない。
 *
 * 動かすのは録音中だけ。待機中は線を1回描いたら止まり、音の経路も作らない。
 *
 * 暗騒音(空調やファン)で波打って見えないよう、静かなときの大きさを基準にし、
 * そこからどれだけ上かで音が入ったかを決める。useAudioCapture が
 * autoGainControl を有効にしている都合で、静かな音ほど持ち上がるため、
 * 固定のしきい値ではなく相対で見る必要がある。これは音量の目安であり、
 * 音声が人の声かどうかを判定するものではない。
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

/** ノイズ床の下限。これより静かでも、ここまでは雑音とみなす。 */
const FLOOR_MIN = 0.004;

/**
 * ノイズ床の何倍を超えたら音を検知するか。
 * 騒がしい部屋では床が持ち上がるので、高くしすぎると音を検知しづらくなる。
 * 実際の部屋で試して調整する余地がある。
 */
const AUDIO_ON = 2.5;

/** 何倍を下回ったら音が弱まったとみなすか。ONより低くして、ばたつきを防ぐ。 */
const AUDIO_OFF = 1.5;

/** 音が弱まってもこの時間は検知状態を保つ(ms)。短い無音で点滅させない。 */
const HOLD_MS = 400;

/** 波形から雑音を抜くときの、ノイズ床に対する倍率。 */
const DRAW_GATE = 3;

const LINE_QUIET = "#c3d2c8";
const LINE_LIVE = "#1e7149";

export function MicLevelMeter({ stream, active, paused }: {
  /** 録音に使っている音声の流れ。無いときは null。 */
  stream: MediaStream | null;
  /** 録音中だけ動かす。 */
  active: boolean;
  /** 録音を一時停止している。 */
  paused: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [hearing, setHearing] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    // 録音の切り替え直後に、前回の検知状態を持ち越さない。
    setHearing(false);

    // 音の経路。録音中だけ作る。録音とは別で、音はどこへも流れない。
    let context: AudioContext | undefined;
    let analyser: AnalyserNode | undefined;
    // 型引数を省くと ArrayBufferLike になり、getFloatTimeDomainData が受け取れない。
    let samples: Float32Array<ArrayBuffer> | undefined;
    const canListen = active && !paused && stream !== null && stream.getAudioTracks().length > 0;
    if (canListen && typeof AudioContext !== "undefined") {
      context = new AudioContext();
      if (context.state === "suspended") {
        void context.resume().catch(() => {
          // 再開できない環境では、平らな波形のままにする。
        });
      }
      analyser = context.createAnalyser();
      analyser.fftSize = 2048;
      context.createMediaStreamSource(stream).connect(analyser);
      samples = new Float32Array(analyser.fftSize);
    }
    let width = 0;
    let noiseFloor = FLOOR_MIN;
    let soundAt = 0;
    let lastFrameAt = performance.now();
    let lastResumeAttemptAt = Number.NEGATIVE_INFINITY;
    /** ヒステリシスと保持を含めた、いまの判定。 */
    let live = false;
    /** 画面へ伝えてある値。変わったときだけ伝える。 */
    let reported = false;

    const render = () => {
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      const middle = HEIGHT / 2;
      const reach = middle - 1;
      ctx.clearRect(0, 0, width, HEIGHT);
      ctx.beginPath();
      ctx.lineWidth = 1.6;
      ctx.lineJoin = "round";

      if (!analyser || !samples) {
        // 待機中は平らな線。音も読まない。
        ctx.strokeStyle = LINE_QUIET;
        ctx.moveTo(0, middle);
        ctx.lineTo(width, middle);
        ctx.stroke();
        return;
      }

      // 画面を隠した後に止まった AudioContext を再開する。
      // 再開できない環境で毎フレーム試さないよう、試行は1秒に1回まで。
      const resumeAttemptAt = performance.now();
      if (context && context.state === "suspended" && resumeAttemptAt - lastResumeAttemptAt >= 1000) {
        lastResumeAttemptAt = resumeAttemptAt;
        void context.resume().catch(() => {
          // 起こせないときは平らなまま。録音と保存には影響しない。
        });
      }

      analyser.getFloatTimeDomainData(samples);

      // 実効値で見る。一点だけ跳ねるクリック音に引きずられないため。
      let squared = 0;
      for (const value of samples) squared += value * value;
      const level = Math.sqrt(squared / samples.length);

      const now = performance.now();
      // 音を検知している間は床を更新しない。長く話しても床が入力に追いついて
      // 検知が消える問題を防ぐ。更新量は画面のFPSに左右されない時間ベース。
      const elapsed = Math.max(0, now - lastFrameAt);
      lastFrameAt = now;
      if (!live) {
        const timeConstant = level < noiseFloor ? 150 : 3000;
        const blend = 1 - Math.exp(-elapsed / timeConstant);
        noiseFloor += (level - noiseFloor) * blend;
      }
      noiseFloor = Math.max(noiseFloor, FLOOR_MIN);

      if (level > noiseFloor * AUDIO_ON) {
        soundAt = now;
        live = true;
      } else if (live && level < noiseFloor * AUDIO_OFF && now - soundAt > HOLD_MS) {
        live = false;
      }
      if (live !== reported) {
        reported = live;
        setHearing(live);
      }

      // 波形を間引いて描く。ノイズ床のぶんを引くので、静かなら平らになる。
      const gate = noiseFloor * DRAW_GATE;
      const step = samples.length / POINTS;
      ctx.strokeStyle = live ? LINE_LIVE : LINE_QUIET;
      for (let index = 0; index < POINTS; index += 1) {
        const raw = samples[Math.floor(index * step)];
        const magnitude = Math.max(0, Math.abs(raw) - gate);
        const value = Math.sign(raw) * magnitude * LEVEL_GAIN;
        const x = (index / (POINTS - 1)) * width;
        const y = middle - Math.max(-1, Math.min(1, value)) * reach;
        if (index === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    };

    const fitToWidth = () => {
      const ratio = window.devicePixelRatio || 1;
      width = Math.max(1, Math.round(canvas.clientWidth));
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(HEIGHT * ratio);
      // 大きさを変えると中身が消え、変換もほどけるので、入れ直して描き直す。
      canvas.getContext("2d")?.setTransform(ratio, 0, 0, ratio, 0, 0);
      render();
    };
    fitToWidth();
    const resize = new ResizeObserver(fitToWidth);
    resize.observe(canvas);

    // 録音していないときは描き直さない。待機中にCPUを回し続けないため。
    let frame = 0;
    if (analyser) {
      const loop = () => {
        render();
        frame = window.requestAnimationFrame(loop);
      };
      loop();
    }

    return () => {
      if (frame) window.cancelAnimationFrame(frame);
      resize.disconnect();
      void context?.close().catch(() => {
        // 閉じられなくても録音や保存には影響しない。
      });
    };
  }, [active, paused, stream]);

  const label = paused ? "一時停止中" : !active ? "録音待機中" : hearing ? "音を検知しています" : "音を待っています";

  return <div className="mic-level-meter" style={{ display: "flex", alignItems: "center", gap: 12, margin: "0 0 8px" }}>
    <canvas
      ref={canvasRef}
      role="img"
      aria-label={paused ? "録音を一時停止しています" : active ? (hearing ? "マイクの音を検知しています" : "マイク入力を待っています") : "録音していません"}
      style={{ flex: "1 1 auto", width: "100%", height: HEIGHT, display: "block" }}
    />
    <span style={{ flex: "0 0 auto", color: active && hearing ? LINE_LIVE : "#607668", fontSize: 11, fontWeight: 700, whiteSpace: "nowrap" }}>
      {label}
    </span>
  </div>;
}
