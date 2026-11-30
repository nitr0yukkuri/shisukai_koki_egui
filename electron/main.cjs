const path = require("node:path");
const { fileURLToPath } = require("node:url");
const { app, BrowserWindow, ipcMain, session } = require("electron");
const { sessionBus } = require("./session-bus.cjs");

let mainWindow;
let joinWindow;
let trustedDevOrigin;

const indexPath = path.resolve(__dirname, "../dist/index.html");
const joinPath = path.resolve(__dirname, "../dist/join.html");
const maxAudioChunkBytes = 1024 * 1024;

function getWindows() {
  return [mainWindow, joinWindow].filter((window) => window && !window.isDestroyed());
}

function getWindowForSender(webContents) {
  return getWindows().find((window) => window.webContents === webContents) ?? null;
}

function isTrustedAppUrl(rawUrl) {
  try {
    const destination = new URL(rawUrl);
    if (trustedDevOrigin) {
      return destination.origin === trustedDevOrigin
        && ["/", "/join.html"].includes(destination.pathname)
        && !destination.username
        && !destination.password;
    }
    if (destination.protocol !== "file:") return false;
    const candidate = path.resolve(fileURLToPath(destination));
    return candidate === indexPath || candidate === joinPath;
  } catch {
    return false;
  }
}

function isTrustedMediaRequest(webContents, requestingUrl, isMainFrame = true) {
  if (!webContents || isMainFrame !== true || !getWindowForSender(webContents)) return false;
  return isTrustedAppUrl(requestingUrl || webContents.getURL());
}

function installMediaPermissionHandlers() {
  session.defaultSession.setPermissionCheckHandler((webContents, permission, _requestingOrigin, details = {}) => {
    if (permission !== "media") return false;
    const mediaType = details.mediaType;
    return isTrustedMediaRequest(webContents, details.requestingUrl, details.isMainFrame)
      && (mediaType === "audio" || mediaType === "video");
  });

  session.defaultSession.setPermissionRequestHandler((webContents, permission, callback, details = {}) => {
    if (permission !== "media" || !isTrustedMediaRequest(webContents, details.requestingUrl, true)) {
      callback(false);
      return;
    }
    const mediaTypes = Array.isArray(details.mediaTypes) ? details.mediaTypes : [];
    const allowed = mediaTypes.length > 0 && mediaTypes.every((type) => type === "audio" || type === "video");
    callback(allowed);
  });
}

function createAppWindow(entry) {
  const isJoin = entry === "join";
  const window = new BrowserWindow({
    width: isJoin ? 1120 : 1320,
    height: isJoin ? 760 : 800,
    minWidth: isJoin ? 720 : 640,
    minHeight: isJoin ? 560 : 560,
    frame: false,
    backgroundColor: "#eaf4f1",
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  window.webContents.on("will-navigate", (event) => {
    if (isTrustedAppUrl(event.url)) return;
    event.preventDefault();
  });

  const pageLoad = app.isPackaged
    ? window.loadFile(isJoin ? joinPath : indexPath)
    : window.loadURL(new URL(isJoin ? "/join.html" : "/", `${trustedDevOrigin}/`).href);
  pageLoad.catch((error) => console.error("じょぶはんの画面を読み込めませんでした。", error));
  return window;
}

function createWindow() {
  if (!app.isPackaged) {
    const devServerUrl = process.env.VITE_DEV_SERVER_URL;
    const trustedDevUrl = devServerUrl ? new URL(devServerUrl) : null;
    if (trustedDevUrl && (
      trustedDevUrl.protocol !== "http:"
      || trustedDevUrl.hostname !== "127.0.0.1"
      || trustedDevUrl.port !== "5173"
      || trustedDevUrl.pathname !== "/"
      || trustedDevUrl.username
      || trustedDevUrl.password
    )) {
      throw new Error("開発サーバーは http://127.0.0.1:5173/ のみ利用できます。");
    }
    trustedDevOrigin = trustedDevUrl?.origin;
  }

  installMediaPermissionHandlers();
  mainWindow = createAppWindow("main");
  mainWindow.on("closed", () => { mainWindow = undefined; });
}

function getTrustedWindow(event) {
  const window = getWindowForSender(event.sender);
  if (!window || event.senderFrame !== event.sender.mainFrame) return null;
  if (!isTrustedAppUrl(event.senderFrame.url)) return null;
  return window;
}

function toAudioBuffer(data) {
  if (data instanceof ArrayBuffer) return Buffer.from(data);
  if (ArrayBuffer.isView(data)) return Buffer.from(data.buffer, data.byteOffset, data.byteLength);
  return null;
}

ipcMain.handle("window:minimize", (event) => getTrustedWindow(event)?.minimize());

ipcMain.handle("window:toggle-maximize", (event) => {
  const window = getTrustedWindow(event);
  if (!window) return;
  if (window.isMaximized()) window.unmaximize();
  else window.maximize();
});

ipcMain.handle("window:close", (event) => getTrustedWindow(event)?.close());

ipcMain.handle("window:open-join", (event) => {
  const source = getTrustedWindow(event);
  if (!source || source !== mainWindow) return;
  if (!joinWindow || joinWindow.isDestroyed()) {
    joinWindow = createAppWindow("join");
    joinWindow.on("closed", () => { joinWindow = undefined; });
  } else {
    joinWindow.focus();
  }
});

ipcMain.on("audio:chunk", (event, payload) => {
  if (!getTrustedWindow(event) || !payload || typeof payload !== "object") return;
  const { sessionId, sequence, mimeType, data } = payload;
  if (typeof sessionId !== "string" || !/^[\w:-]{1,80}$/u.test(sessionId)) return;
  if (!Number.isSafeInteger(sequence) || sequence < 0) return;
  if (typeof mimeType !== "string" || !/^audio\/(webm|ogg|mp4|wav)(;|$)/iu.test(mimeType)) return;
  const buffer = toAudioBuffer(data);
  if (!buffer || buffer.byteLength === 0 || buffer.byteLength > maxAudioChunkBytes) return;

  // Audio is passed to a local transcription adapter through this in-memory bus; it is not written to disk.
  sessionBus.emit("audio:chunk", { sessionId, sequence, mimeType, data: Buffer.from(buffer) });
});

function isTranscriptPayload(value) {
  return value && typeof value === "object"
    && typeof value.id === "string" && value.id.length <= 80
    && typeof value.text === "string" && value.text.length <= 5000
    && Number.isFinite(value.timestamp);
}

sessionBus.on("stt:partial", (payload) => {
  if (mainWindow && !mainWindow.isDestroyed() && isTranscriptPayload(payload)) {
    mainWindow.webContents.send("stt:partial", {
      id: payload.id,
      text: payload.text,
      timestamp: payload.timestamp,
    });
  }
});

sessionBus.on("stt:final", (payload) => {
  if (mainWindow && !mainWindow.isDestroyed() && isTranscriptPayload(payload)) {
    mainWindow.webContents.send("stt:final", {
      id: payload.id,
      text: payload.text,
      timestamp: payload.timestamp,
    });
  }
});

sessionBus.on("metrics:update", (payload) => {
  if (!payload || typeof payload !== "object") return;
  const { speechRateWpm, fillerCount, silenceCount } = payload;
  if (![speechRateWpm, fillerCount, silenceCount].every((value) => Number.isFinite(value) && value >= 0)) return;
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send("metrics:update", { speechRateWpm, fillerCount, silenceCount });
});

app.whenReady().then(createWindow);

app.on("activate", () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
