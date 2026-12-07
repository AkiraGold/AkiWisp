import path from "path";
import { fileURLToPath } from "url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function isLoopbackAddress(address) {
  const host = String(address || "").replace(/^::ffff:/, "");
  return (
    host === "127.0.0.1" ||
    host === "::1" ||
    host === "localhost" ||
    host === ""
  );
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  const apiToken = String(env.AKI_WISP_API_TOKEN || "").trim();

  return {
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: {
        "@": path.resolve(__dirname, "./src"),
      },
    },
    server: {
      host: true,
      proxy: {
        "/api": {
          target: "http://127.0.0.1:8787",
          changeOrigin: true,
          timeout: 0,
          proxyTimeout: 0,
          configure: (proxy) => {
            // Auto-inject token only for loopback; LAN must send access code.
            proxy.on("proxyReq", (proxyReq, req) => {
              if (!apiToken) return;
              if (!isLoopbackAddress(req.socket?.remoteAddress)) return;
              if (
                req.headers["x-akiwisp-api-token"] ||
                String(req.headers.authorization || "").startsWith("Bearer ")
              ) {
                return;
              }
              proxyReq.setHeader("X-AkiWisp-Api-Token", apiToken);
            });
          },
        },
      },
    },
  };
});
