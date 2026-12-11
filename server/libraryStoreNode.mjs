import fs from "node:fs/promises";
import path from "node:path";

const PACK_FORMAT = "utasen-jingle-pack";
const SCHEMA_VERSION = 1;

function sanitizeId(raw) {
  const clean = String(raw || "")
    .replace(/[^a-zA-Z0-9._-]/g, "_")
    .replace(/^\.+/, "")
    .slice(0, 96);
  if (!clean) {
    throw new Error("Invalid identifier");
  }
  return clean;
}

async function writeAtomic(targetPath, data) {
  const dir = path.dirname(targetPath);
  await fs.mkdir(dir, { recursive: true });
  const tmpPath = `${targetPath}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  await fs.writeFile(tmpPath, data);
  await fs.rename(tmpPath, targetPath);
}

/**
 * File-backed Utasen Jingle Library store (Option 3, aligned with Option 5's
 * Karamel portable folder layout).
 *
 * Layout:
 *   <libraryDir>/library.json         — index, assignments, activeJingleId
 *   <libraryDir>/jingles/<id>.json    — JingleDocument JSON
 *   <libraryDir>/jingles/<id>.mid     — auto-synced Standard MIDI File (SMF1)
 *   <libraryDir>/samples/manifest.json
 *   <libraryDir>/samples/<filename>   — custom .sf2 / .wav assets
 */
export class DiskLibraryStore {
  constructor(libraryDir) {
    this.libraryDir = path.resolve(libraryDir);
    this.jinglesDir = path.join(this.libraryDir, "jingles");
    this.samplesDir = path.join(this.libraryDir, "samples");
    this.manifestPath = path.join(this.libraryDir, "library.json");
    this.samplesManifestPath = path.join(this.samplesDir, "manifest.json");
  }

  async ensureDirs() {
    await fs.mkdir(this.jinglesDir, { recursive: true });
    await fs.mkdir(this.samplesDir, { recursive: true });
  }

  async readLibraryMeta() {
    try {
      const raw = await fs.readFile(this.manifestPath, "utf8");
      const parsed = JSON.parse(raw);
      return {
        format: PACK_FORMAT,
        schemaVersion: SCHEMA_VERSION,
        activeJingleId: parsed.activeJingleId ?? null,
        assignments: Array.isArray(parsed.assignments) ? parsed.assignments : [],
        updatedAt: parsed.updatedAt ?? new Date().toISOString(),
      };
    } catch {
      return {
        format: PACK_FORMAT,
        schemaVersion: SCHEMA_VERSION,
        activeJingleId: null,
        assignments: [],
        updatedAt: new Date().toISOString(),
      };
    }
  }

  async writeLibraryMeta(meta) {
    await this.ensureDirs();
    const payload = {
      format: PACK_FORMAT,
      schemaVersion: SCHEMA_VERSION,
      activeJingleId: meta.activeJingleId ?? null,
      assignments: Array.isArray(meta.assignments) ? meta.assignments : [],
      updatedAt: new Date().toISOString(),
    };
    await writeAtomic(this.manifestPath, JSON.stringify(payload, null, 2));
    return payload;
  }

  async listJingles() {
    await this.ensureDirs();
    const entries = await fs.readdir(this.jinglesDir);
    const jingles = [];
    for (const entry of entries) {
      if (!entry.endsWith(".json") || entry.startsWith(".")) continue;
      try {
        const raw = await fs.readFile(path.join(this.jinglesDir, entry), "utf8");
        const doc = JSON.parse(raw);
        if (doc && typeof doc.id === "string") {
          jingles.push(doc);
        }
      } catch {
        // Skip malformed file rather than failing the whole library
      }
    }
    jingles.sort((a, b) =>
      String(a.stationCode || "").localeCompare(String(b.stationCode || ""))
    );
    return jingles;
  }

  async putJingle(doc, midiBuffer = null) {
    await this.ensureDirs();
    const safeId = sanitizeId(doc.id);
    const jsonPath = path.join(this.jinglesDir, `${safeId}.json`);
    await writeAtomic(jsonPath, JSON.stringify(doc, null, 2));

    if (midiBuffer && midiBuffer.byteLength > 0) {
      const midiPath = path.join(this.jinglesDir, `${safeId}.mid`);
      await writeAtomic(midiPath, midiBuffer);
    }

    const meta = await this.readLibraryMeta();
    meta.activeJingleId = doc.id;
    await this.writeLibraryMeta(meta);
    return doc;
  }

  async deleteJingle(id) {
    await this.ensureDirs();
    const safeId = sanitizeId(id);
    const jsonPath = path.join(this.jinglesDir, `${safeId}.json`);
    const midiPath = path.join(this.jinglesDir, `${safeId}.mid`);
    await fs.rm(jsonPath, { force: true });
    await fs.rm(midiPath, { force: true });
  }

  async replaceAll({ jingles = [], assignments = [], activeJingleId = null }) {
    await this.ensureDirs();
    const existing = await fs.readdir(this.jinglesDir);
    const nextIds = new Set(jingles.map((j) => sanitizeId(j.id)));

    for (const file of existing) {
      if (file.endsWith(".json")) {
        const stem = file.slice(0, -5);
        if (!nextIds.has(stem)) {
          await fs.rm(path.join(this.jinglesDir, file), { force: true });
          await fs.rm(path.join(this.jinglesDir, `${stem}.mid`), { force: true });
        }
      }
    }

    for (const doc of jingles) {
      const safeId = sanitizeId(doc.id);
      await writeAtomic(
        path.join(this.jinglesDir, `${safeId}.json`),
        JSON.stringify(doc, null, 2)
      );
    }

    await this.writeLibraryMeta({
      activeJingleId: activeJingleId ?? jingles[0]?.id ?? null,
      assignments,
    });
  }

  async listAssets() {
    await this.ensureDirs();
    try {
      const raw = await fs.readFile(this.samplesManifestPath, "utf8");
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  async saveAsset({ id, kind, name, rootMidi, mimeType, buffer }) {
    await this.ensureDirs();
    const safeId = sanitizeId(id);
    const ext =
      kind === "sf2"
        ? ".sf2"
        : mimeType?.includes("mpeg")
          ? ".mp3"
          : mimeType?.includes("ogg")
            ? ".ogg"
            : ".wav";
    const filename = `${safeId}${ext}`;
    await writeAtomic(path.join(this.samplesDir, filename), buffer);

    const existing = await this.listAssets();
    const entry = {
      id: safeId,
      kind,
      name: String(name || safeId),
      rootMidi: typeof rootMidi === "number" ? rootMidi : 60,
      mimeType: mimeType || (kind === "sf2" ? "application/octet-stream" : "audio/wav"),
      filename,
      savedAt: new Date().toISOString(),
    };
    const filtered = existing.filter((a) => a.id !== safeId);
    filtered.push(entry);
    await writeAtomic(this.samplesManifestPath, JSON.stringify(filtered, null, 2));
    return entry;
  }

  async readAssetBuffer(id) {
    const safeId = sanitizeId(id);
    const assets = await this.listAssets();
    const meta = assets.find((a) => a.id === safeId);
    if (!meta) return null;
    const data = await fs.readFile(path.join(this.samplesDir, meta.filename));
    return { meta, data };
  }

  async deleteAsset(id) {
    const safeId = sanitizeId(id);
    const assets = await this.listAssets();
    const target = assets.find((a) => a.id === safeId);
    if (target) {
      await fs.rm(path.join(this.samplesDir, target.filename), { force: true });
    }
    const next = assets.filter((a) => a.id !== safeId);
    await writeAtomic(this.samplesManifestPath, JSON.stringify(next, null, 2));
  }

  async getSnapshot() {
    const [jingles, meta, assets] = await Promise.all([
      this.listJingles(),
      this.readLibraryMeta(),
      this.listAssets(),
    ]);
    return {
      libraryDir: this.libraryDir,
      jingles,
      assignments: meta.assignments,
      activeJingleId: meta.activeJingleId,
      assets,
    };
  }
}
