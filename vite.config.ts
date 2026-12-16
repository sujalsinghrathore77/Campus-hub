import {previewUnavailable} from "./server/preview/settings";
import { reviewEntryLocation } from "./src/config/reviewEntry";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
export default defineConfig({
  plugins: [
    react(),
    {
      name: "review-entry",
      configureServer(server) {
        server.middlewares.use((req, res, next) => {
          if(previewUnavailable(new URL(req.url ?? "/", "http://local.test").pathname)){res.statusCode=404;res.end();return}
          if(/^\/admin(?:\/[^.]*)?$/.test((req.url??"").split("?")[0])) req.url="/admin/index.html";
          const entry = reviewEntryLocation(
            new URL(req.url ?? "/", "http://local.test"),
            req.method ?? "GET",
          );
          if (!entry) return next();
          res.statusCode = 302;
          res.setHeader("Location", entry);
          res.setHeader("Cache-Control", "no-store");
          res.end();
        });
      },
    },
  ],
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
