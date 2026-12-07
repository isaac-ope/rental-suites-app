import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      // The web app calls /api/*; in dev that goes straight to the Fastify server.
      "/api": {
        target: "http://localhost:3001",
        rewrite: (path) => path.replace(/^\/api/, ""),
      },
      // Uploaded photos are served by the API under /uploads/* — proxy them
      // unchanged so card thumbnails resolve in dev.
      "/uploads": {
        target: "http://localhost:3001",
      },
    },
  },
});