import react from "@vitejs/plugin-react";
import { copyFileSync, createReadStream, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { defineConfig, type Plugin } from "vite";

const developmentCsp: Plugin = {
  name: "jobuhan-development-csp",
  transformIndexHtml: {
    order: "post",
    handler(html, context) {
      if (!context.server) {
        return html;
      }

      const scriptPolicy = html.match(/script-src 'self'(?: 'wasm-unsafe-eval')?;/u)?.[0];
      const connectionPolicy = html.match(/connect-src 'self'(?: stun:)?;/u)?.[0];
      if (!scriptPolicy || !connectionPolicy) {
        throw new Error("開発用Content Security Policyが見つかりません。");
      }

      return html.replace(
        scriptPolicy,
        `${scriptPolicy.slice(0, -1)} http://127.0.0.1:5173 'unsafe-inline';`,
      ).replace(
        connectionPolicy,
        "connect-src 'self' stun: http://127.0.0.1:5173 ws://127.0.0.1:5173;",
      );
    },
  },
};

const visionWasmFiles = [
  "vision_wasm_module_internal.js",
  "vision_wasm_module_internal.wasm",
];

const mediaPipeVisionAssets: Plugin = {
  name: "jobuhan-mediapipe-vision-assets",
  configureServer(server) {
    const sourceDirectory = resolve(import.meta.dirname, "node_modules/@mediapipe/tasks-vision/wasm");
    server.middlewares.use("/mediapipe/wasm", (request, response, next) => {
      const fileName = decodeURIComponent(request.url?.split("?")[0] ?? "").replace(/^\/+/, "");
      if (!visionWasmFiles.includes(fileName)) {
        next();
        return;
      }
      response.setHeader("Content-Type", fileName.endsWith(".wasm") ? "application/wasm" : "text/javascript");
      createReadStream(resolve(sourceDirectory, fileName)).on("error", next).pipe(response);
    });
  },
  closeBundle() {
    const sourceDirectory = resolve(import.meta.dirname, "node_modules/@mediapipe/tasks-vision/wasm");
    const outputDirectory = resolve(import.meta.dirname, "dist/mediapipe/wasm");
    mkdirSync(outputDirectory, { recursive: true });
    for (const fileName of visionWasmFiles) {
      copyFileSync(resolve(sourceDirectory, fileName), resolve(outputDirectory, fileName));
    }
  },
};

export default defineConfig({
  base: "./",
  plugins: [react(), developmentCsp, mediaPipeVisionAssets],
  server: {
    host: "127.0.0.1",
    port: 5173,
    strictPort: true,
  },
  build: {
    rollupOptions: {
      input: {
        main: resolve(import.meta.dirname, "index.html"),
        join: resolve(import.meta.dirname, "join.html"),
      },
    },
  },
});
