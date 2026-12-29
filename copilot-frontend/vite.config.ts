import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "node:path";
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  return {
    plugins: [react(), tailwindcss()],
    resolve: { alias: { "@": path.resolve(process.cwd(), "src") } },
    server: {
      port: 5180,
      proxy: {
        "/api": {
          target: env.KERNELBENCH_PROXY_TARGET || "http://127.0.0.1:4174",
          changeOrigin: false,
        },
      },
    },
  };
});
