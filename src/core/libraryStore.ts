import {
  JINGLE_PACK_FORMAT,
  JINGLE_SCHEMA_VERSION,
  type JingleAssignment,
  type JingleDocument,
  type JingleLibraryPack,
} from "./schema";
import { STARTER_JINGLES } from "./presets";

const STORAGE_KEY_JINGLES = "utasen-jingle.library.jingles.v1";
const STORAGE_KEY_ASSIGNMENTS = "utasen-jingle.library.assignments.v1";

export interface LibraryState {
  jingles: JingleDocument[];
  assignments: JingleAssignment[];
}

export const SAMPLE_ASSIGNMENTS: JingleAssignment[] = [
  {
    id: "asgn-demo-1",
    songUid: "karamel-demo-midnight-ginza",
    songTitle: "ミッドナイト銀座 · Midnight Ginza",
    songArtist: "Sakura Chroma",
    jingleId: "preset-ut03-midnight-arcade",
    stationCode: "UT-03",
    lineColor: "#00A7E3",
    assignedAt: "2026-12-11T00:00:00.000Z",
    notes: "Pre-song departure cue for synth-pop city nights",
  },
  {
    id: "asgn-demo-2",
    songUid: "karamel-demo-tokyo-love-story",
    songTitle: "東京 Love Story 2024",
    songArtist: "Kenji & 美香",
    jingleId: "preset-ut01-morning-loop",
    stationCode: "UT-01",
    lineColor: "#80C241",
    assignedAt: "2026-12-11T00:00:00.000Z",
    notes: "Bright JR-SH Yamanote departure chime",
  },
];

export function loadLibraryState(): LibraryState {
  try {
    const rawJingles = localStorage.getItem(STORAGE_KEY_JINGLES);
    const rawAssignments = localStorage.getItem(STORAGE_KEY_ASSIGNMENTS);

    const jingles: JingleDocument[] = rawJingles
      ? JSON.parse(rawJingles)
      : STARTER_JINGLES;
    const assignments: JingleAssignment[] = rawAssignments
      ? JSON.parse(rawAssignments)
      : SAMPLE_ASSIGNMENTS;

    return {
      jingles: Array.isArray(jingles) && jingles.length > 0 ? jingles : STARTER_JINGLES,
      assignments: Array.isArray(assignments) ? assignments : [],
    };
  } catch {
    return {
      jingles: STARTER_JINGLES,
      assignments: SAMPLE_ASSIGNMENTS,
    };
  }
}

export function saveLibraryState(state: LibraryState): void {
  try {
    localStorage.setItem(STORAGE_KEY_JINGLES, JSON.stringify(state.jingles));
    localStorage.setItem(STORAGE_KEY_ASSIGNMENTS, JSON.stringify(state.assignments));
  } catch {
    // Ignore storage quota errors in restricted browsing contexts
  }
}

export function serializeLibraryPack(state: LibraryState): string {
  const pack: JingleLibraryPack = {
    format: JINGLE_PACK_FORMAT,
    schemaVersion: JINGLE_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    jingles: state.jingles,
    assignments: state.assignments,
  };
  return JSON.stringify(pack, null, 2);
}

export function parseLibraryPack(jsonText: string): JingleLibraryPack {
  const parsed = JSON.parse(jsonText) as Partial<JingleLibraryPack>;
  if (parsed.format !== JINGLE_PACK_FORMAT) {
    throw new Error(
      `Unsupported pack format: expected "${JINGLE_PACK_FORMAT}".`
    );
  }
  if (!Array.isArray(parsed.jingles) || !Array.isArray(parsed.assignments)) {
    throw new Error("Invalid Utasen Jingle Pack: missing jingles or assignments.");
  }
  return {
    format: JINGLE_PACK_FORMAT,
    schemaVersion: JINGLE_SCHEMA_VERSION,
    exportedAt: parsed.exportedAt ?? new Date().toISOString(),
    jingles: parsed.jingles,
    assignments: parsed.assignments,
  };
}

export interface KaramelSongRef {
  songUid: string;
  title: string;
  artist: string;
}

/**
 * Parses a Karamel portable `song.json` (version 1 or 2) or an array of song objects
 * so users can import songs from their Karamel library and bind custom jingles to them.
 */
export function parseKaramelSongMetadata(jsonText: string): KaramelSongRef[] {
  const parsed = JSON.parse(jsonText) as unknown;
  const items = Array.isArray(parsed)
    ? parsed
    : typeof parsed === "object" && parsed !== null && Array.isArray((parsed as { songs?: unknown[] }).songs)
      ? (parsed as { songs: unknown[] }).songs
      : [parsed];

  const out: KaramelSongRef[] = [];
  for (const item of items) {
    if (!item || typeof item !== "object") continue;
    const obj = item as Record<string, unknown>;
    const songUid = String(
      obj.song_uid ?? obj.songUid ?? obj.id ?? `song-${out.length + 1}`
    );
    const title = String(obj.title ?? obj.name ?? "Untitled Song");
    const artist = String(obj.artist ?? obj.artist_name ?? "Unknown Artist");
    out.push({ songUid, title, artist });
  }
  return out;
}
