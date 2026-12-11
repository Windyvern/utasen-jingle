import { exportJingleToMidi } from "./midiCodec";
import {
  IndexedDBStore,
  migrateStarterPresets,
  type PersistedWorkspaceSnapshot,
  type StoredBinaryAsset,
} from "./idbStorage";
import type { JingleAssignment, JingleDocument } from "./schema";

export type StorageMode = "karamel-kpack" | "disk+idb" | "idb";

export interface StorageStatus {
  mode: StorageMode;
  diskPath?: string;
  saving: boolean;
  lastSavedAt?: string;
  error?: string;
}

/**
 * Option 5 forward-compatibility contract:
 * When embedded inside a Karamel Utasen `.kpack`, the host shell can expose
 * `window.__UTASEN_KARAMEL_BRIDGE__` so jingles and song bindings persist
 * directly into Karamel's `.karamel/jingles/` library.
 */
export interface KaramelHostBridge {
  readonly label?: string;
  loadLibrary(): Promise<{
    jingles: JingleDocument[];
    assignments: JingleAssignment[];
    activeJingleId?: string | null;
  }>;
  putJingle(doc: JingleDocument, midiBytes: Uint8Array): Promise<void>;
  deleteJingle(id: string): Promise<void>;
  saveAssignments(assignments: JingleAssignment[]): Promise<void>;
  saveActiveJingleId?(id: string): Promise<void>;
}

declare global {
  interface Window {
    __UTASEN_KARAMEL_BRIDGE__?: KaramelHostBridge;
  }
}

interface DiskAssetMeta {
  id: string;
  kind: "sf2" | "sample";
  name: string;
  rootMidi?: number;
  mimeType: string;
  savedAt: string;
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    const sub = bytes.subarray(i, i + chunk);
    binary += String.fromCharCode(...sub);
  }
  return btoa(binary);
}

export class LibraryStorageManager {
  private readonly idb = new IndexedDBStore();
  private status: StorageStatus = { mode: "idb", saving: false };
  private listeners = new Set<(status: StorageStatus) => void>();
  private karamelBridge: KaramelHostBridge | null = null;
  private diskApiBase = "/api/library";

  public subscribe(listener: (status: StorageStatus) => void): () => void {
    this.listeners.add(listener);
    listener(this.status);
    return () => this.listeners.delete(listener);
  }

  public getStatus(): StorageStatus {
    return this.status;
  }

  private setStatus(patch: Partial<StorageStatus>): void {
    this.status = { ...this.status, ...patch };
    for (const l of this.listeners) l(this.status);
  }

  private async probeDiskApi(): Promise<{ ok: boolean; libraryDir?: string }> {
    if (
      typeof window !== "undefined" &&
      window.location.hostname.endsWith(".github.io")
    ) {
      return { ok: false };
    }
    try {
      const res = await fetch(`${this.diskApiBase}/status`, {
        method: "GET",
        cache: "no-store",
      });
      if (!res.ok) return { ok: false };
      const ct = res.headers.get("content-type") || "";
      if (!ct.includes("application/json")) return { ok: false };
      const data = (await res.json()) as { ok?: boolean; libraryDir?: string };
      return { ok: Boolean(data.ok), libraryDir: data.libraryDir };
    } catch {
      return { ok: false };
    }
  }

  /**
   * Hydrates the workspace in priority order:
   *   1. Karamel `.kpack` host bridge (Option 5, if embedded in Karamel)
   *   2. Local Disk Server API (`/api/library`, Option 3) + IndexedDB mirror (Option 1)
   *   3. Browser IndexedDB (Option 1 standalone)
   */
  public async init(): Promise<PersistedWorkspaceSnapshot> {
    const idbSnap = await this.idb.loadSnapshot();

    // 1. Check Option 5 Karamel .kpack host bridge
    if (typeof window !== "undefined" && window.__UTASEN_KARAMEL_BRIDGE__) {
      this.karamelBridge = window.__UTASEN_KARAMEL_BRIDGE__;
      try {
        const hostData = await this.karamelBridge.loadLibrary();
        const jingles =
          hostData.jingles.length > 0
            ? migrateStarterPresets(hostData.jingles)
            : idbSnap.jingles;
        const assignments =
          hostData.assignments.length > 0
            ? hostData.assignments
            : idbSnap.assignments;
        const activeJingleId =
          hostData.activeJingleId &&
          jingles.some((j) => j.id === hostData.activeJingleId)
            ? hostData.activeJingleId
            : jingles[0].id;

        this.setStatus({
          mode: "karamel-kpack",
          diskPath: this.karamelBridge.label || "Karamel Library",
          saving: false,
        });
        await this.idb.replaceAll({ jingles, assignments, activeJingleId });
        return {
          jingles,
          assignments,
          activeJingleId,
          assets: idbSnap.assets,
        };
      } catch {
        this.karamelBridge = null;
      }
    }

    // 2. Probe Option 3 Local Disk Server API
    const diskProbe = await this.probeDiskApi();
    if (diskProbe.ok) {
      this.setStatus({
        mode: "disk+idb",
        diskPath: diskProbe.libraryDir,
        saving: false,
      });

      try {
        const res = await fetch(this.diskApiBase, { cache: "no-store" });
        if (res.ok) {
          const diskSnap = (await res.json()) as {
            jingles: JingleDocument[];
            assignments: JingleAssignment[];
            activeJingleId?: string | null;
            assets: DiskAssetMeta[];
          };

          if (diskSnap.jingles.length > 0) {
            const migrated = migrateStarterPresets(diskSnap.jingles);
            const activeJingleId =
              diskSnap.activeJingleId &&
              migrated.some((j) => j.id === diskSnap.activeJingleId)
                ? diskSnap.activeJingleId
                : migrated[0].id;

            // Load binary assets from disk if missing from IDB cache
            const assetMap = new Map(idbSnap.assets.map((a) => [a.id, a]));
            for (const meta of diskSnap.assets || []) {
              if (!assetMap.has(meta.id)) {
                try {
                  const aRes = await fetch(
                    `${this.diskApiBase}/assets/${encodeURIComponent(meta.id)}`,
                    { cache: "no-store" }
                  );
                  if (aRes.ok) {
                    const buf = await aRes.arrayBuffer();
                    const asset: StoredBinaryAsset = {
                      id: meta.id,
                      kind: meta.kind,
                      name: meta.name,
                      rootMidi: meta.rootMidi,
                      mimeType: meta.mimeType,
                      data: buf,
                      savedAt: meta.savedAt,
                    };
                    assetMap.set(asset.id, asset);
                    await this.idb.putAsset(asset);
                  }
                } catch {
                  // Continue even if one asset fails
                }
              }
            }

            await this.idb.replaceAll({
              jingles: migrated,
              assignments: diskSnap.assignments,
              activeJingleId,
            });
            return {
              jingles: migrated,
              assignments: diskSnap.assignments,
              activeJingleId,
              assets: Array.from(assetMap.values()),
            };
          } else {
            // Disk directory is brand new: seed it with starters/IDB data + .mid files!
            await this.syncFullToDisk(idbSnap);
            return idbSnap;
          }
        }
      } catch {
        // Fall through to IDB snapshot if disk fetch failed mid-init
      }
    }

    // 3. Standalone Option 1 Browser IndexedDB mode
    this.setStatus({ mode: "idb", saving: false });
    return idbSnap;
  }

  private async syncFullToDisk(snap: PersistedWorkspaceSnapshot): Promise<void> {
    if (this.status.mode !== "disk+idb") return;
    await fetch(`${this.diskApiBase}/replace`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        jingles: snap.jingles,
        assignments: snap.assignments,
        activeJingleId: snap.activeJingleId,
      }),
    });
    // Also emit .mid files for every jingle on disk
    for (const j of snap.jingles) {
      await this.pushJingleToDisk(j);
    }
    for (const asset of snap.assets) {
      await this.pushAssetToDisk(asset);
    }
  }

  private async pushJingleToDisk(doc: JingleDocument): Promise<void> {
    const midiBytes = exportJingleToMidi(doc);
    await fetch(`${this.diskApiBase}/jingles/${encodeURIComponent(doc.id)}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        jingle: doc,
        midiBase64: uint8ToBase64(midiBytes),
      }),
    });
  }

  private async pushAssetToDisk(asset: StoredBinaryAsset): Promise<void> {
    const qs = new URLSearchParams({
      id: asset.id,
      kind: asset.kind,
      name: asset.name,
      rootMidi: String(asset.rootMidi ?? 60),
    });
    await fetch(`${this.diskApiBase}/assets?${qs.toString()}`, {
      method: "POST",
      headers: { "Content-Type": asset.mimeType || "application/octet-stream" },
      body: asset.data,
    });
  }

  public async saveJingle(doc: JingleDocument): Promise<void> {
    this.setStatus({ saving: true, error: undefined });
    try {
      await this.idb.putJingle(doc);

      if (this.karamelBridge) {
        const midiBytes = exportJingleToMidi(doc);
        await this.karamelBridge.putJingle(doc, midiBytes);
      } else if (this.status.mode === "disk+idb") {
        await this.pushJingleToDisk(doc);
      }

      this.setStatus({ saving: false, lastSavedAt: new Date().toISOString() });
    } catch (err) {
      this.setStatus({
        saving: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  public async deleteJingle(id: string): Promise<void> {
    this.setStatus({ saving: true, error: undefined });
    try {
      await this.idb.deleteJingle(id);
      if (this.karamelBridge) {
        await this.karamelBridge.deleteJingle(id);
      } else if (this.status.mode === "disk+idb") {
        await fetch(`${this.diskApiBase}/jingles/${encodeURIComponent(id)}`, {
          method: "DELETE",
        });
      }
      this.setStatus({ saving: false, lastSavedAt: new Date().toISOString() });
    } catch (err) {
      this.setStatus({
        saving: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  public async saveAssignments(assignments: JingleAssignment[]): Promise<void> {
    this.setStatus({ saving: true, error: undefined });
    try {
      await this.idb.saveAssignments(assignments);
      if (this.karamelBridge) {
        await this.karamelBridge.saveAssignments(assignments);
      } else if (this.status.mode === "disk+idb") {
        await fetch(`${this.diskApiBase}/assignments`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ assignments }),
        });
      }
      this.setStatus({ saving: false, lastSavedAt: new Date().toISOString() });
    } catch (err) {
      this.setStatus({
        saving: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  public async saveActiveJingleId(activeJingleId: string): Promise<void> {
    await this.idb.saveActiveJingleId(activeJingleId);
    if (this.karamelBridge?.saveActiveJingleId) {
      await this.karamelBridge.saveActiveJingleId(activeJingleId);
    } else if (this.status.mode === "disk+idb") {
      await fetch(`${this.diskApiBase}/workspace`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ activeJingleId }),
      }).catch(() => {});
    }
  }

  public async replaceAll(
    snapshot: Omit<PersistedWorkspaceSnapshot, "assets">
  ): Promise<void> {
    this.setStatus({ saving: true, error: undefined });
    try {
      await this.idb.replaceAll(snapshot);
      if (this.status.mode === "disk+idb") {
        await fetch(`${this.diskApiBase}/replace`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(snapshot),
        });
        for (const j of snapshot.jingles) {
          await this.pushJingleToDisk(j);
        }
      }
      this.setStatus({ saving: false, lastSavedAt: new Date().toISOString() });
    } catch (err) {
      this.setStatus({
        saving: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  public async saveBinaryAsset(asset: StoredBinaryAsset): Promise<void> {
    this.setStatus({ saving: true, error: undefined });
    try {
      await this.idb.putAsset(asset);
      if (this.status.mode === "disk+idb") {
        await this.pushAssetToDisk(asset);
      }
      this.setStatus({ saving: false, lastSavedAt: new Date().toISOString() });
    } catch (err) {
      this.setStatus({
        saving: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }
}
