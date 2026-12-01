/**
 * マイクが拾っている音を、そのまま波形で見せる。
 *
 * 静かなときは平らな線、声が入ると波打つ。録音した音が本当に入っているかを、
 * 利用者がその場で確かめられるようにするためのもの。
 *
 * 録音に使っている MediaStream をそのまま受け取り、波の形を読むだけ。
 * 音はどこにも送らないし、保存もしない。useAudioCapture 側には手を入れていない。
 *
 * 動かすのは録音中だけ。待機中は線を1回描いたら止まり、音の経路も作らない。
 *
 * 暗騒音(空調やファン)で波打って見えないよう、静かなときの大きさを測り続け、
 * そこからどれだけ上かで声かどうかを決める。useAudioCapture が
 * autoGainControl を有効にしている都合で、静かな音ほど持ち上がるため、
 * 固定のしきい値ではなく相対で見る必要がある。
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
 * ノイズ床の何倍を超えたら「声が入った」とみなすか。
 * 騒がしい部屋では床が持ち上がるので、高くしすぎると声を拾えなくなる。
 * 実際の部屋で試して調整する余地がある。
 */
const SPEECH_ON = 2.5;

/** 何倍を下回ったら「切れた」とみなすか。ONより低くして、ばたつきを防ぐ。 */
const SPEECH_OFF = 1.5;

/** 声が切れてもこの時間は「拾っている」ままにする(ms)。言葉の切れ目で点滅させない。 */
const HOLD_MS = 400;

/** 波形から雑音を抜くときの、ノイズ床に対する倍率。 */
const DRAW_GATE = 3;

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

    // 音の経路。録音中だけ作る。録音とは別で、音はどこへも流れない。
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
    if (!canListen) {
      setHearing(false);
    }

    let width = 0;
    let noiseFloor = FLOOR_MIN;
    let voiceAt = 0;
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

      // 画面が隠れている間に作ると止まったままになることがある。
      // 止まっていると波形がゼロで返るので、描くたびに起こし直す。
      if (context && context.state === "suspended") {
        void context.resume().catch(() => {
          // 起こせないときは平らなまま。録音と保存には影響しない。
        });
      }

      analyser.getFloatTimeDomainData(samples);

      // 実効値で見る。一点だけ跳ねるクリック音に引きずられないため。
      let squared = 0;
      for (const value of samples) squared += value * value;
      const level = Math.sqrt(squared / samples.length);

      // ノイズ床: 静かなほうへは速く、うるさいほうへはゆっくり追う。
      // 声が続いても床が持ち上がらないようにする。
      noiseFloor = level < noiseFloor
        ? level * 0.2 + noiseFloor * 0.8
        : noiseFloor * 0.999 + level * 0.001;
      noiseFloor = Math.max(noiseFloor, FLOOR_MIN);

      const now = performance.now();
      if (level > noiseFloor * SPEECH_ON) {
        voiceAt = now;
        live = true;
      } else if (level < noiseFloor * SPEECH_OFF && now - voiceAt > HOLD_MS) {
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
  }, [active, stream]);

  const label = !active ? "録音待機中" : hearing ? "声を拾っています" : "音が入っていません";

  return <div className="mic-level-meter" style={{ display: "flex", alignItems: "center", gap: 12, margin: "0 0 8px" }}>
    <canvas
      ref={canvasRef}
      role="img"
      aria-label={active ? (hearing ? "マイクが音を拾っています" : "音が入っていません") : "録音していません"}
      style={{ flex: "1 1 auto", width: "100%", height: HEIGHT, display: "block" }}
    />
    <span style={{ flex: "0 0 auto", color: active && hearing ? LINE_LIVE : "#607668", fontSize: 11, fontWeight: 700, whiteSpace: "nowrap" }}>
      {label}
    </span>
  </div>;
}
