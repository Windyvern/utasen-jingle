import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "node:path";
import { DiskLibraryStore } from "./server/libraryStoreNode.mjs";
import { createLibraryApiHandler } from "./server/httpHandler.mjs";

function utasenDiskLibraryPlugin() {
  const libraryDir =
    process.env.UTASEN_LIBRARY_DIR || path.resolve(process.cwd(), "library");
  const store = new DiskLibraryStore(libraryDir);
  const apiHandler = createLibraryApiHandler(store);

  return {
    name: "utasen-disk-library-api",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (req.url?.startsWith("/api/library")) {
          void apiHandler(req, res, next);
        } else {
          next();
        }
      });
    },
    configurePreviewServer(server) {
      server.middlewares.use((req, res, next) => {
        if (req.url?.startsWith("/api/library")) {
          void apiHandler(req, res, next);
        } else {
          next();
        }
      });
    },
  };
}

export default defineConfig({
  base: "./",
  plugins: [react(), utasenDiskLibraryPlugin()],
  server: {
    port: 5185,
  },
});
