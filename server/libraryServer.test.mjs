import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { EventEmitter } from "node:events";
import { afterEach, describe, expect, it } from "vitest";
import { DiskLibraryStore } from "./libraryStoreNode.mjs";
import { createLibraryApiHandler } from "./httpHandler.mjs";

function invokeHandler(handler, { method = "GET", url = "/", headers = {}, body = null }) {
  return new Promise((resolve, reject) => {
    const req = new EventEmitter();
    req.method = method;
    req.url = url;
    req.headers = headers;
    req.destroy = () => {};

    let statusCode = 200;
    let resHeaders = {};
    const chunks = [];
    const res = {
      writeHead(code, hdrs = {}) {
        statusCode = code;
        resHeaders = hdrs;
      },
      end(chunk) {
        if (chunk !== undefined && chunk !== null) {
          chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
        }
        resolve({
          statusCode,
          headers: resHeaders,
          buffer: Buffer.concat(chunks),
        });
      },
    };

    Promise.resolve(handler(req, res, () => resolve({ statusCode: 404, headers: {}, buffer: Buffer.alloc(0) })))
      .catch(reject);

    queueMicrotask(() => {
      if (body !== null && body !== undefined) {
        const buf = Buffer.isBuffer(body) ? body : Buffer.from(body);
        req.emit("data", buf);
      }
      req.emit("end");
    });
  });
}

describe("DiskLibraryStore & /api/library HTTP handler (Option 3)", () => {
  const tempDirs = [];

  afterEach(async () => {
    while (tempDirs.length > 0) {
      const d = tempDirs.pop();
      await fs.rm(d, { recursive: true, force: true });
    }
  });

  it("persists jingle JSON, auto-synced MIDI, assignments, and binary samples on disk", async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "utasen-disk-"));
    tempDirs.push(tmp);

    const store = new DiskLibraryStore(tmp);
    const jingle = {
      schemaVersion: 1,
      id: "preset-ut04-shinkansen-chime",
      stationCode: "UT-04",
      title: "Shinkansen Chime",
      bpm: 108,
      notes: [],
    };
    const fakeMidi = Buffer.from([0x4d, 0x54, 0x68, 0x64, 0x00, 0x00, 0x00, 0x06]);

    await store.putJingle(jingle, fakeMidi);

    const savedJson = path.join(tmp, "jingles", `${jingle.id}.json`);
    const savedMid = path.join(tmp, "jingles", `${jingle.id}.mid`);
    expect((await fs.stat(savedMid)).size).toBe(fakeMidi.byteLength);
    expect(JSON.parse(await fs.readFile(savedJson, "utf8")).id).toBe(jingle.id);

    const fakeSample = Buffer.from([0x52, 0x49, 0x46, 0x46, 0x10, 0x20, 0x30, 0x40]);
    await store.saveAsset({
      id: "sample-chime-1",
      kind: "sample",
      name: "Test Chime",
      rootMidi: 60,
      mimeType: "audio/wav",
      buffer: fakeSample,
    });

    const loadedAsset = await store.readAssetBuffer("sample-chime-1");
    expect(loadedAsset).not.toBeNull();
    expect(Buffer.compare(loadedAsset.data, fakeSample)).toBe(0);

    const reloaded = new DiskLibraryStore(tmp);
    const snap = await reloaded.getSnapshot();
    expect(snap.jingles).toHaveLength(1);
    expect(snap.activeJingleId).toBe(jingle.id);
    expect(snap.assets).toHaveLength(1);

    await reloaded.deleteJingle(jingle.id);
    const afterDelete = await reloaded.getSnapshot();
    expect(afterDelete.jingles).toHaveLength(0);
  });

  it("handles /api/library status, jingle PUT/GET/DELETE, and binary asset upload/download", async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "utasen-api-"));
    tempDirs.push(tmp);

    const store = new DiskLibraryStore(tmp);
    const handler = createLibraryApiHandler(store);

    const statusRes = await invokeHandler(handler, {
      method: "GET",
      url: "/api/library/status",
    });
    expect(statusRes.statusCode).toBe(200);
    const statusJson = JSON.parse(statusRes.buffer.toString("utf8"));
    expect(statusJson.ok).toBe(true);
    expect(statusJson.mode).toBe("disk");

    const jingle = {
      id: "jng-test-01",
      stationCode: "UT-09",
      title: "Midnight Express",
      bpm: 124,
    };
    const midiBuf = Buffer.from("MThd-mock-midi");
    const putRes = await invokeHandler(handler, {
      method: "PUT",
      url: `/api/library/jingles/${jingle.id}`,
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        jingle,
        midiBase64: midiBuf.toString("base64"),
      }),
    });
    expect(putRes.statusCode).toBe(200);

    // Upload binary SF2 asset
    const sf2Bytes = Buffer.from("RIFFxxxxsfbk-demo");
    const upRes = await invokeHandler(handler, {
      method: "POST",
      url: "/api/library/assets?id=sf2-primary&kind=sf2&name=DemoSF2",
      headers: { "content-type": "application/octet-stream" },
      body: sf2Bytes,
    });
    expect(upRes.statusCode).toBe(200);

    // Fetch binary SF2 asset back
    const dlRes = await invokeHandler(handler, {
      method: "GET",
      url: "/api/library/assets/sf2-primary",
    });
    expect(dlRes.statusCode).toBe(200);
    expect(Buffer.compare(dlRes.buffer, sf2Bytes)).toBe(0);

    // Fetch full library snapshot
    const libRes = await invokeHandler(handler, {
      method: "GET",
      url: "/api/library",
    });
    const libJson = JSON.parse(libRes.buffer.toString("utf8"));
    expect(libJson.jingles).toHaveLength(1);
    expect(libJson.jingles[0].id).toBe("jng-test-01");
    expect(libJson.assets).toHaveLength(1);
  });
});
