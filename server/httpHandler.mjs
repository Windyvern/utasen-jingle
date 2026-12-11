const MAX_JSON_BYTES = 16 * 1024 * 1024; // 16 MB
const MAX_BINARY_BYTES = 80 * 1024 * 1024; // 80 MB (supports large SoundFonts)

function readRawBody(req, maxBytes) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on("data", (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error("Payload exceeds limit"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(body);
}

/**
 * Shared HTTP middleware for `/api/library/*`.
 * Mounted both by Vite dev server and by the standalone executable server (`libraryServer.mjs`).
 */
export function createLibraryApiHandler(store) {
  return async function handleLibraryApi(req, res, next) {
    const urlObj = new URL(req.url || "/", "http://localhost");
    const pathname = urlObj.pathname;

    if (!pathname.startsWith("/api/library")) {
      if (typeof next === "function") next();
      return false;
    }

    try {
      const method = (req.method || "GET").toUpperCase();

      if (pathname === "/api/library/status" && method === "GET") {
        const snap = await store.getSnapshot();
        sendJson(res, 200, {
          ok: true,
          mode: "disk",
          version: "0.2.0",
          libraryDir: snap.libraryDir,
          jingleCount: snap.jingles.length,
          assignmentCount: snap.assignments.length,
          assetCount: snap.assets.length,
        });
        return true;
      }

      if (pathname === "/api/library" && method === "GET") {
        const snap = await store.getSnapshot();
        sendJson(res, 200, snap);
        return true;
      }

      if (pathname === "/api/library/replace" && method === "PUT") {
        const raw = await readRawBody(req, MAX_JSON_BYTES);
        const body = JSON.parse(raw.toString("utf8"));
        await store.replaceAll(body);
        sendJson(res, 200, { ok: true });
        return true;
      }

      if (pathname === "/api/library/assignments" && method === "PUT") {
        const raw = await readRawBody(req, MAX_JSON_BYTES);
        const body = JSON.parse(raw.toString("utf8"));
        const meta = await store.readLibraryMeta();
        meta.assignments = Array.isArray(body.assignments) ? body.assignments : [];
        await store.writeLibraryMeta(meta);
        sendJson(res, 200, { ok: true });
        return true;
      }

      if (pathname === "/api/library/workspace" && method === "PUT") {
        const raw = await readRawBody(req, MAX_JSON_BYTES);
        const body = JSON.parse(raw.toString("utf8"));
        const meta = await store.readLibraryMeta();
        meta.activeJingleId = body.activeJingleId ?? meta.activeJingleId;
        await store.writeLibraryMeta(meta);
        sendJson(res, 200, { ok: true });
        return true;
      }

      const jingleMatch = pathname.match(/^\/api\/library\/jingles\/([^/]+)$/);
      if (jingleMatch) {
        const id = decodeURIComponent(jingleMatch[1]);
        if (method === "PUT") {
          const raw = await readRawBody(req, MAX_JSON_BYTES);
          const body = JSON.parse(raw.toString("utf8"));
          const doc = body.jingle ?? body;
          const midiBuf =
            typeof body.midiBase64 === "string" && body.midiBase64.length > 0
              ? Buffer.from(body.midiBase64, "base64")
              : null;
          await store.putJingle({ ...doc, id }, midiBuf);
          sendJson(res, 200, { ok: true });
          return true;
        }
        if (method === "DELETE") {
          await store.deleteJingle(id);
          sendJson(res, 200, { ok: true });
          return true;
        }
      }

      if (pathname === "/api/library/assets" && method === "POST") {
        const id = urlObj.searchParams.get("id") || `asset-${Date.now()}`;
        const kind = urlObj.searchParams.get("kind") === "sf2" ? "sf2" : "sample";
        const name = urlObj.searchParams.get("name") || id;
        const rootMidi = Number(urlObj.searchParams.get("rootMidi") || 60);
        const mimeType =
          req.headers["content-type"] || "application/octet-stream";
        const buffer = await readRawBody(req, MAX_BINARY_BYTES);
        const saved = await store.saveAsset({
          id,
          kind,
          name,
          rootMidi,
          mimeType,
          buffer,
        });
        sendJson(res, 200, { ok: true, asset: saved });
        return true;
      }

      const assetMatch = pathname.match(/^\/api\/library\/assets\/([^/]+)$/);
      if (assetMatch) {
        const id = decodeURIComponent(assetMatch[1]);
        if (method === "GET") {
          const found = await store.readAssetBuffer(id);
          if (!found) {
            sendJson(res, 404, { error: "Asset not found" });
            return true;
          }
          res.writeHead(200, {
            "Content-Type": found.meta.mimeType || "application/octet-stream",
            "Cache-Control": "no-store",
          });
          res.end(found.data);
          return true;
        }
        if (method === "DELETE") {
          await store.deleteAsset(id);
          sendJson(res, 200, { ok: true });
          return true;
        }
      }

      sendJson(res, 404, { error: "Unknown library API route" });
      return true;
    } catch (err) {
      sendJson(res, 500, {
        error: err instanceof Error ? err.message : String(err),
      });
      return true;
    }
  };
}
