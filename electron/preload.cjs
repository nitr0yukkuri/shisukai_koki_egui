const { contextBridge, ipcRenderer } = require("electron");

function subscribe(channel, listener) {
  const handler = (_event, payload) => listener(payload);
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
}

contextBridge.exposeInMainWorld("jobuhan", {
  runtime: {
    electron: process.versions.electron ?? "unknown",
    node: process.versions.node,
    platform: process.platform,
  },
  window: {
    minimize: () => ipcRenderer.invoke("window:minimize"),
    toggleMaximize: () => ipcRenderer.invoke("window:toggle-maximize"),
    close: () => ipcRenderer.invoke("window:close"),
    openJoin: () => ipcRenderer.invoke("window:open-join"),
  },
  audio: {
    sendChunk: (chunk) => ipcRenderer.send("audio:chunk", chunk),
  },
  transcript: {
    onPartial: (listener) => subscribe("stt:partial", listener),
    onFinal: (listener) => subscribe("stt:final", listener),
    onMetrics: (listener) => subscribe("metrics:update", listener),
  },
});
