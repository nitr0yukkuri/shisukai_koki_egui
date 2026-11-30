import react from "@vitejs/plugin-react";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";

const projectRoot = path.dirname(fileURLToPath(import.meta.url));

const developmentCsp: Plugin = {
  name: "jobuhan-development-csp",
  transformIndexHtml: {
    order: "post",
    handler(html, context) {
      if (!context.server) {
        return html;
      }

      const scriptPolicy = "script-src 'self';";
      const connectionPolicy = "connect-src 'self' stun:;";
      if (!html.includes(scriptPolicy) || !html.includes(connectionPolicy)) {
        throw new Error("開発用Content Security Policyが見つかりません。");
      }

      return html.replace(
        scriptPolicy,
        "script-src 'self' http://127.0.0.1:5173 'unsafe-inline';",
      ).replace(
        connectionPolicy,
        "connect-src 'self' http://127.0.0.1:5173 ws://127.0.0.1:5173 stun:;",
      );
    },
  },
};

export default defineConfig({
  base: "./",
  plugins: [react(), developmentCsp],
  server: {
    host: "127.0.0.1",
    port: 5173,
    strictPort: true,
  },
  build: {
    rollupOptions: {
      input: {
        main: path.resolve(projectRoot, "index.html"),
        join: path.resolve(projectRoot, "join.html"),
      },
    },
  },
});
