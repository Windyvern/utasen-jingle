export const JINGLE_SCHEMA_VERSION = 1 as const;
export const JINGLE_PACK_FORMAT = "utasen-jingle-pack" as const;

export type TrainSoundType = "sh-fm" | "sc-mallet" | "ikst-ep" | "chime-pa";

export type PAProfile = "studio" | "platform-pa" | "concourse";

export type TrackRole = "lead" | "harmony" | "bass" | "accent";

export type TrackSourceMode = "bank" | "sf2" | "sample";

export type JingleOrigin = "manual" | "assisted" | "generated";

export type ScaleId =
  | "chromatic"
  | "major"
  | "minor"
  | "major-pentatonic"
  | "yo"
  | "in";

export interface JingleNote {
  id: string;
  trackId: string;
  /** MIDI pitch 0-127 (60 = C4) */
  midi: number;
  /** Start offset in quarter-note beats (0-based) */
  startBeat: number;
  /** Length in quarter-note beats */
  durationBeats: number;
  /** Normalized velocity 0.05 - 1.0 */
  velocity: number;
}

export interface JingleTrack {
  id: string;
  name: string;
  role: TrackRole;
  soundType: TrainSoundType;
  sourceMode: TrackSourceMode;
  sf2PresetKey?: string;
  customSampleId?: string;
  volume: number;
  muted: boolean;
  solo: boolean;
  color: string;
  /** General MIDI program number (0-127) used on .mid export */
  gmProgram: number;
}

/**
 * Links a jingle back to a Karamel library song and optional analyzed musical section.
 * Designed to align directly with Karamel's `Song.song_uid`, `song_analysis.json`,
 * `melody.json`, and `stems_midi.json` schemas.
 */
export interface SongSourceRef {
  songUid?: string;
  title?: string;
  artist?: string;
  sectionKind?: "chorus" | "hook" | "intro" | "bridge" | "custom";
  startSec?: number;
  endSec?: number;
  detectedKey?: string;
  detectedBpm?: number;
}

export interface QualityMetric {
  id:
    | "duration"
    | "cadence"
    | "contour"
    | "harmony"
    | "density";
  label: string;
  score: number; // 0..100
  status: "pass" | "warn" | "info";
  detail: string;
}

export interface JingleQualityReport {
  overallScore: number; // 0..100
  verdict: "ready" | "tune" | "draft";
  durationSeconds: number;
  noteCount: number;
  metrics: QualityMetric[];
  suggestions: string[];
}

export interface JingleDocument {
  schemaVersion: typeof JINGLE_SCHEMA_VERSION;
  id: string;
  stationCode: string;
  title: string;
  subtitle: string;
  bpm: number;
  beatsPerBar: number;
  lengthBars: number;
  keyRoot: number; // 0 = C .. 11 = B
  scale: ScaleId;
  paProfile: PAProfile;
  origin: JingleOrigin;
  sourceRef?: SongSourceRef;
  tracks: JingleTrack[];
  notes: JingleNote[];
  tags: string[];
  updatedAt: string;
}

export interface JingleAssignment {
  id: string;
  /** Permanent Karamel song identifier (Song.song_uid) or custom slug */
  songUid: string;
  songTitle: string;
  songArtist: string;
  jingleId: string;
  stationCode: string;
  lineColor: string;
  assignedAt: string;
  notes?: string;
}

export interface JingleLibraryPack {
  format: typeof JINGLE_PACK_FORMAT;
  schemaVersion: typeof JINGLE_SCHEMA_VERSION;
  exportedAt: string;
  jingles: JingleDocument[];
  assignments: JingleAssignment[];
  /** Optional priority-ordered title/artist/work keyword rules (v0.3+). */
  matchRules?: JingleMatchRule[];
}

/**
 * Normalized privacy-safe song query used by local matchers and any future
 * opt-in remote/central jingle library lookup during song preparation.
 * Carries only song title/artist metadata (never user, library, or audio data).
 */
export interface SongLookupKey {
  title: string;
  artist: string;
  normalizedTitle: string;
  normalizedArtist: string;
  songUid?: string;
  workTitle?: string;
}

export interface JingleMatchRule {
  id: string;
  name: string;
  priority: number;
  match: {
    titleKeywords?: string[];
    artistKeywords?: string[];
    workKeywords?: string[];
    tags?: string[];
    bpmRange?: [number, number];
  };
  jingleId: string;
  stationCode?: string;
  lineColor?: string;
}

export interface JingleLookupMatch {
  jingleId: string;
  confidence: number; // 0..1
  matchKind:
    | "song_uid"
    | "exact-title-artist"
    | "keyword-rule"
    | "remote-catalog";
  source: "local" | "remote";
  jingle?: JingleDocument;
  stationCode?: string;
  lineColor?: string;
}

/**
 * Pluggable seam for resolving a song to a jingle during preparation or preview.
 * Local providers run first; any future central/community remote provider remains
 * strictly opt-in (default-off) and caches accepted jingles locally.
 */
export interface JingleLookupProvider {
  readonly id: string;
  readonly kind: "local" | "remote";
  readonly enabledByDefault: boolean;
  lookup(query: SongLookupKey): Promise<JingleLookupMatch[]>;
}

/**
 * Normalizes multilingual song titles and artist names (EN/FR/JP) into a stable,
 * punctuation-insensitive lookup token for local rules and future catalog matching.
 */
export function normalizeLookupText(value: string): string {
  return value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\p{P}\p{S}]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function buildSongLookupKey(
  title: string,
  artist: string,
  opts: { songUid?: string; workTitle?: string } = {}
): SongLookupKey {
  return {
    title,
    artist,
    normalizedTitle: normalizeLookupText(title),
    normalizedArtist: normalizeLookupText(artist),
    songUid: opts.songUid,
    workTitle: opts.workTitle,
  };
}

/**
 * Forward-looking plugin seams for the song-to-jingle generation roadmap.
 * Implemented in v0.2+ without altering JingleDocument or JingleLibraryPack.
 */
export interface ExtractedSongFeatures {
  songUid: string;
  title: string;
  artist: string;
  bpm: number;
  keyRoot: number;
  scale: ScaleId;
  sections: Array<{
    kind: "intro" | "verse" | "prechorus" | "chorus" | "bridge" | "outro" | "instrumental";
    startSec: number;
    endSec: number;
    energy: number;
    catchiness: number;
  }>;
  vocalNotes: Array<{
    midi: number;
    startSec: number;
    durationSec: number;
    confidence: number;
  }>;
}

export interface JingleGenerationOptions {
  targetDurationSec: [number, number];
  preferredSoundType?: TrainSoundType;
  preserveKey: boolean;
  addHarmony: boolean;
  cadenceEnding: "authentic" | "plagal" | "bright-lift";
}

export interface JingleGeneratorPipeline {
  readonly id: string;
  readonly name: string;
  generate(
    features: ExtractedSongFeatures,
    options: JingleGenerationOptions
  ): Promise<JingleDocument>;
}

export const NOTE_NAMES = [
  "C",
  "C#",
  "D",
  "D#",
  "E",
  "F",
  "F#",
  "G",
  "G#",
  "A",
  "A#",
  "B",
] as const;

export const SCALE_INTERVALS: Record<ScaleId, readonly number[]> = {
  chromatic: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
  major: [0, 2, 4, 5, 7, 9, 11],
  minor: [0, 2, 3, 5, 7, 8, 10],
  "major-pentatonic": [0, 2, 4, 7, 9],
  yo: [0, 2, 5, 7, 9], // Japanese bright folk/transit pentatonic (D-E-G-A-B)
  in: [0, 1, 5, 7, 8], // Japanese Miyako-bushi pentatonic (D-Eb-G-A-Bb)
};

export const SCALE_LABELS: Record<ScaleId, string> = {
  chromatic: "Chromatic (All)",
  major: "Major · 長調",
  minor: "Minor · 短調",
  "major-pentatonic": "Pentatonic · 五音",
  yo: "Yo Scale · 陽旋法",
  in: "In Scale · 陰旋法",
};

export function midiToNoteName(midi: number): string {
  const octave = Math.floor(midi / 12) - 1;
  const pc = ((midi % 12) + 12) % 12;
  return `${NOTE_NAMES[pc]}${octave}`;
}

export function isPitchInScale(
  midi: number,
  keyRoot: number,
  scale: ScaleId
): boolean {
  if (scale === "chromatic") return true;
  const interval = (((midi - keyRoot) % 12) + 12) % 12;
  return SCALE_INTERVALS[scale].includes(interval);
}

export function totalBeats(doc: Pick<JingleDocument, "beatsPerBar" | "lengthBars">): number {
  return doc.beatsPerBar * doc.lengthBars;
}

export function jingleDurationSeconds(
  doc: Pick<JingleDocument, "bpm" | "beatsPerBar" | "lengthBars">
): number {
  return (totalBeats(doc) / Math.max(30, doc.bpm)) * 60;
}
