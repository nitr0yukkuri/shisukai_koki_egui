import { Image } from "./Image";
import type { GazeStatus } from "../gaze/useGazeAttention";

export function TopBar({ title, canGoBack, canGoForward, goBack, goForward, showGazeIndicator = false, gazeStatus = "idle" }: {
  title: string; canGoBack: boolean; canGoForward: boolean; goBack: () => void; goForward: () => void;
  showGazeIndicator?: boolean; gazeStatus?: GazeStatus;
}) {
  const gazeLabels: Record<GazeStatus, string> = {
    idle: "録音中はカメラ映像から端末内で視線を確認します。映像は保存されません",
    attentive: "画面を見ています",
    away: "画面から視線が外れています",
    unavailable: "視線を確認できません。カメラと顔の位置を確認してください",
  };
  return <header className="app-topbar">
    <div className="topbar-history-controls" aria-label="画面履歴">
      <button type="button" aria-label="前の画面へ" title="前の画面へ" disabled={!canGoBack} onClick={goBack}>←</button>
      <button type="button" aria-label="次の画面へ" title="次の画面へ" disabled={!canGoForward} onClick={goForward}>→</button>
    </div>
    <div className="topbar-context"><Image name="app-topbar-leaf.svg" className="topbar-leaf" /><span>{title}</span>
      {showGazeIndicator && <span className={`gaze-indicator is-${gazeStatus}`} role="img" aria-label={gazeLabels[gazeStatus]} title={gazeLabels[gazeStatus]}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2.5 12s3.2-6.2 9.5-6.2 9.5 6.2 9.5 6.2-3.2 6.2-9.5 6.2S2.5 12 2.5 12Z" /><circle cx="12" cy="12" r="2.7" /></svg>
      </span>}
    </div>
    <div className="window-controls" aria-label="ウィンドウ操作">
      <button type="button" aria-label="最小化" onClick={() => void window.jobuhan?.window.minimize()}><Image name="window-minimize.svg" /></button>
      <button type="button" aria-label="最大化" onClick={() => void window.jobuhan?.window.toggleMaximize()}><Image name="window-maximize.svg" /></button>
      <button type="button" aria-label="閉じる" onClick={() => void window.jobuhan?.window.close()}><Image name="window-close.svg" /></button>
    </div>
  </header>;
}
