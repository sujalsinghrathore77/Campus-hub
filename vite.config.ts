import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5180,
    strictPort: true,
    proxy: Object.fromEntries(
      [
        "/api",
        "/signin-with-chatgpt",
        "/signout-with-chatgpt",
        "/__local-test-signin",
      ].map((path) => [
        path,
        { target: "http://127.0.0.1:8787", changeOrigin: false },
      ]),
    ),
  },
});
