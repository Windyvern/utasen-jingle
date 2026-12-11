import type { JingleAssignment, JingleDocument } from "./schema";
import { STARTER_JINGLES } from "./presets";
import { SAMPLE_ASSIGNMENTS } from "./libraryStore";

export interface StoredBinaryAsset {
  id: string;
  kind: "sf2" | "sample";
  name: string;
  rootMidi?: number;
  mimeType: string;
  data: ArrayBuffer;
  savedAt: string;
}

export interface PersistedWorkspaceSnapshot {
  jingles: JingleDocument[];
  assignments: JingleAssignment[];
  activeJingleId: string;
  assets: StoredBinaryAsset[];
}

const DB_NAME = "utasen-jingle-db";
const DB_VERSION = 1;

const STORE_JINGLES = "jingles";
const STORE_ASSIGNMENTS = "assignments";
const STORE_META = "meta";
const STORE_ASSETS = "assets";

const LEGACY_LS_JINGLES = "utasen-jingle.library.jingles.v1";
const LEGACY_LS_ASSIGNMENTS = "utasen-jingle.library.assignments.v1";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB unavailable in this environment."));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_JINGLES)) {
        db.createObjectStore(STORE_JINGLES, { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains(STORE_ASSIGNMENTS)) {
        db.createObjectStore(STORE_ASSIGNMENTS, { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains(STORE_META)) {
        db.createObjectStore(STORE_META, { keyPath: "key" });
      }
      if (!db.objectStoreNames.contains(STORE_ASSETS)) {
        db.createObjectStore(STORE_ASSETS, { keyPath: "id" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("Failed to open IndexedDB."));
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("IndexedDB transaction error."));
    tx.onabort = () => reject(tx.error ?? new Error("IndexedDB transaction aborted."));
  });
}

function reqPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("IndexedDB request error."));
  });
}

/**
 * Migrates untouched v0.1 Shinkansen preset (which used chime-pa) to the corrected v0.2 sc-mallet preset,
 * and adds the new UT-05 Arrival Bell starter if absent.
 */
export function migrateStarterPresets(jingles: JingleDocument[]): JingleDocument[] {
  const fixedShinkansen = STARTER_JINGLES.find(
    (j) => j.id === "preset-ut04-shinkansen-chime"
  );
  const arrivalBell = STARTER_JINGLES.find(
    (j) => j.id === "preset-ut05-arrival-bell"
  );

  const mapped = jingles.map((j) => {
    if (
      j.id === "preset-ut04-shinkansen-chime" &&
      j.updatedAt === "2026-12-11T00:00:00.000Z" &&
      fixedShinkansen
    ) {
      return fixedShinkansen;
    }
    return j;
  });

  if (arrivalBell && !mapped.some((j) => j.id === arrivalBell.id)) {
    // Append only if user still has default presets present
    if (mapped.some((j) => j.id.startsWith("preset-ut"))) {
      mapped.push(arrivalBell);
    }
  }
  return mapped;
}

export class IndexedDBStore {
  private dbPromise: Promise<IDBDatabase> | null = null;

  private getDb(): Promise<IDBDatabase> {
    if (!this.dbPromise) {
      this.dbPromise = openDb();
    }
    return this.dbPromise;
  }

  public async loadSnapshot(): Promise<PersistedWorkspaceSnapshot> {
    try {
      const db = await this.getDb();
      const tx = db.transaction(
        [STORE_JINGLES, STORE_ASSIGNMENTS, STORE_META, STORE_ASSETS],
        "readonly"
      );

      const [jinglesRaw, assignmentsRaw, metaRaw, assetsRaw] = await Promise.all([
        reqPromise<JingleDocument[]>(tx.objectStore(STORE_JINGLES).getAll()),
        reqPromise<JingleAssignment[]>(tx.objectStore(STORE_ASSIGNMENTS).getAll()),
        reqPromise<{ key: string; activeJingleId?: string } | undefined>(
          tx.objectStore(STORE_META).get("workspace")
        ),
        reqPromise<StoredBinaryAsset[]>(tx.objectStore(STORE_ASSETS).getAll()),
      ]);

      if (jinglesRaw.length > 0) {
        const migrated = migrateStarterPresets(jinglesRaw);
        migrated.sort((a, b) => a.stationCode.localeCompare(b.stationCode));
        const activeId =
          metaRaw?.activeJingleId &&
          migrated.some((j) => j.id === metaRaw.activeJingleId)
            ? metaRaw.activeJingleId
            : migrated[0].id;
        return {
          jingles: migrated,
          assignments: assignmentsRaw,
          activeJingleId: activeId,
          assets: assetsRaw,
        };
      }

      // First run on IndexedDB: migrate from v0.1 localStorage if present, else seed starters
      const migratedFromLegacy = this.readLegacyLocalStorage();
      const initial: PersistedWorkspaceSnapshot = {
        jingles: migrateStarterPresets(migratedFromLegacy.jingles),
        assignments: migratedFromLegacy.assignments,
        activeJingleId: migratedFromLegacy.jingles[0]?.id ?? STARTER_JINGLES[0].id,
        assets: [],
      };
      await this.replaceAll(initial);
      return initial;
    } catch {
      return {
        jingles: STARTER_JINGLES,
        assignments: SAMPLE_ASSIGNMENTS,
        activeJingleId: STARTER_JINGLES[0].id,
        assets: [],
      };
    }
  }

  private readLegacyLocalStorage(): {
    jingles: JingleDocument[];
    assignments: JingleAssignment[];
  } {
    try {
      const rawJ = localStorage.getItem(LEGACY_LS_JINGLES);
      const rawA = localStorage.getItem(LEGACY_LS_ASSIGNMENTS);
      const jingles: JingleDocument[] = rawJ ? JSON.parse(rawJ) : STARTER_JINGLES;
      const assignments: JingleAssignment[] = rawA
        ? JSON.parse(rawA)
        : SAMPLE_ASSIGNMENTS;
      return {
        jingles:
          Array.isArray(jingles) && jingles.length > 0 ? jingles : STARTER_JINGLES,
        assignments: Array.isArray(assignments) ? assignments : SAMPLE_ASSIGNMENTS,
      };
    } catch {
      return { jingles: STARTER_JINGLES, assignments: SAMPLE_ASSIGNMENTS };
    }
  }

  public async replaceAll(snapshot: Omit<PersistedWorkspaceSnapshot, "assets">): Promise<void> {
    try {
      const db = await this.getDb();
      const tx = db.transaction(
        [STORE_JINGLES, STORE_ASSIGNMENTS, STORE_META],
        "readwrite"
      );
      const jStore = tx.objectStore(STORE_JINGLES);
      const aStore = tx.objectStore(STORE_ASSIGNMENTS);
      const mStore = tx.objectStore(STORE_META);

      jStore.clear();
      for (const j of snapshot.jingles) jStore.put(j);

      aStore.clear();
      for (const a of snapshot.assignments) aStore.put(a);

      mStore.put({
        key: "workspace",
        activeJingleId: snapshot.activeJingleId,
        updatedAt: new Date().toISOString(),
      });

      await txDone(tx);
    } catch {
      // Ignore in restricted environments
    }
  }

  public async putJingle(doc: JingleDocument): Promise<void> {
    try {
      const db = await this.getDb();
      const tx = db.transaction([STORE_JINGLES, STORE_META], "readwrite");
      tx.objectStore(STORE_JINGLES).put(doc);
      tx.objectStore(STORE_META).put({
        key: "workspace",
        activeJingleId: doc.id,
        updatedAt: new Date().toISOString(),
      });
      await txDone(tx);
    } catch {
      // Ignore in restricted environments
    }
  }

  public async deleteJingle(id: string): Promise<void> {
    try {
      const db = await this.getDb();
      const tx = db.transaction(STORE_JINGLES, "readwrite");
      tx.objectStore(STORE_JINGLES).delete(id);
      await txDone(tx);
    } catch {
      // Ignore
    }
  }

  public async saveAssignments(assignments: JingleAssignment[]): Promise<void> {
    try {
      const db = await this.getDb();
      const tx = db.transaction(STORE_ASSIGNMENTS, "readwrite");
      const store = tx.objectStore(STORE_ASSIGNMENTS);
      store.clear();
      for (const a of assignments) store.put(a);
      await txDone(tx);
    } catch {
      // Ignore
    }
  }

  public async saveActiveJingleId(activeJingleId: string): Promise<void> {
    try {
      const db = await this.getDb();
      const tx = db.transaction(STORE_META, "readwrite");
      tx.objectStore(STORE_META).put({
        key: "workspace",
        activeJingleId,
        updatedAt: new Date().toISOString(),
      });
      await txDone(tx);
    } catch {
      // Ignore
    }
  }

  public async putAsset(asset: StoredBinaryAsset): Promise<void> {
    try {
      const db = await this.getDb();
      const tx = db.transaction(STORE_ASSETS, "readwrite");
      // Keep only one active SF2 stored under fixed id "sf2-primary" so storage stays clean
      tx.objectStore(STORE_ASSETS).put(asset);
      await txDone(tx);
    } catch {
      // Ignore
    }
  }

  public async deleteAsset(id: string): Promise<void> {
    try {
      const db = await this.getDb();
      const tx = db.transaction(STORE_ASSETS, "readwrite");
      tx.objectStore(STORE_ASSETS).delete(id);
      await txDone(tx);
    } catch {
      // Ignore
    }
  }
}
