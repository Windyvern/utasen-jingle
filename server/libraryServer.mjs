#!/usr/bin/env node
/**
 * Standalone Utasen Jingle Studio server (Option 3).
 * Serves both the `/api/library/*` local disk persistence API and the production `dist/` web app.
 *
 * Usage:
 *   node server/libraryServer.mjs [--dir ./library] [--port 4185] [--host 127.0.0.1]
 *
 * Also supports pointing directly at a Karamel portable jingles directory:
 *   node server/libraryServer.mjs --dir /path/to/karamel/.karamel/jingles
 */

import http from "node:http";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DiskLibraryStore } from "./libraryStoreNode.mjs";
import { createLibraryApiHandler } from "./httpHandler.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, "..");

function parseArgs(argv) {
  const args = {
    dir: process.env.UTASEN_LIBRARY_DIR || path.join(projectRoot, "library"),
    port: Number(process.env.UTASEN_PORT || 4185),
    host: process.env.UTASEN_HOST || "127.0.0.1",
  };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--dir" && argv[i + 1]) args.dir = argv[++i];
    else if (argv[i] === "--port" && argv[i + 1]) args.port = Number(argv[++i]);
    else if (argv[i] === "--host" && argv[i + 1]) args.host = argv[++i];
  }
  return args;
}

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
};

async function serveStatic(distDir, req, res) {
  const urlObj = new URL(req.url || "/", "http://localhost");
  const relPath =
    urlObj.pathname === "/" ? "index.html" : urlObj.pathname.replace(/^\/+/, "");
  const candidate = path.resolve(distDir, relPath);
  if (!candidate.startsWith(distDir)) {
    res.writeHead(403);
    res.end("Forbidden");
    return;
  }

  let filePath = candidate;
  try {
    const stat = await fs.stat(filePath);
    if (stat.isDirectory()) filePath = path.join(filePath, "index.html");
  } catch {
    filePath = path.join(distDir, "index.html");
  }

  try {
    const data = await fs.readFile(filePath);
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      "Content-Type": MIME_TYPES[ext] || "application/octet-stream",
    });
    res.end(data);
  } catch {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("dist/ not found. Run `npm run build` first.");
  }
}

export async function startLibraryServer(options = {}) {
  const dir = options.dir || path.join(projectRoot, "library");
  const port = options.port ?? 4185;
  const host = options.host || "127.0.0.1";
  const distDir = path.join(projectRoot, "dist");

  const store = new DiskLibraryStore(dir);
  await store.ensureDirs();
  const handleApi = createLibraryApiHandler(store);

  const server = http.createServer(async (req, res) => {
    const handled = await handleApi(req, res);
    if (!handled) {
      await serveStatic(distDir, req, res);
    }
  });

  await new Promise((resolve) => server.listen(port, host, resolve));
  const address = server.address();
  const actualPort = typeof address === "object" && address ? address.port : port;
  return { server, port: actualPort, host, libraryDir: store.libraryDir };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = parseArgs(process.argv.slice(2));
  const { port, host, libraryDir } = await startLibraryServer(args);
  console.log(`Utasen Jingle Studio running at http://${host}:${port}`);
  console.log(`Local disk library: ${libraryDir}`);
}
