import {
  JINGLE_SCHEMA_VERSION,
  type JingleDocument,
  type JingleNote,
  type JingleTrack,
} from "./schema";
import { TRAIN_SOUND_BANKS } from "./soundBanks";

function makeStandardTracks(
  leadType: JingleTrack["soundType"],
  harmonyType: JingleTrack["soundType"],
  bassType: JingleTrack["soundType"],
  accentType: JingleTrack["soundType"]
): JingleTrack[] {
  return [
    {
      id: "trk-lead",
      name: "Lead Melody",
      role: "lead",
      soundType: leadType,
      sourceMode: "bank",
      volume: 0.95,
      muted: false,
      solo: false,
      color: TRAIN_SOUND_BANKS[leadType].color,
      gmProgram: TRAIN_SOUND_BANKS[leadType].gmProgram,
    },
    {
      id: "trk-harm",
      name: "Harmony / Arp",
      role: "harmony",
      soundType: harmonyType,
      sourceMode: "bank",
      volume: 0.7,
      muted: false,
      solo: false,
      color: TRAIN_SOUND_BANKS[harmonyType].color,
      gmProgram: TRAIN_SOUND_BANKS[harmonyType].gmProgram,
    },
    {
      id: "trk-bass",
      name: "Chord / Bass",
      role: "bass",
      soundType: bassType,
      sourceMode: "bank",
      volume: 0.62,
      muted: false,
      solo: false,
      color: TRAIN_SOUND_BANKS[bassType].color,
      gmProgram: TRAIN_SOUND_BANKS[bassType].gmProgram,
    },
    {
      id: "trk-accent",
      name: "Bell Accent",
      role: "accent",
      soundType: accentType,
      sourceMode: "bank",
      volume: 0.72,
      muted: false,
      solo: false,
      color: TRAIN_SOUND_BANKS[accentType].color,
      gmProgram: TRAIN_SOUND_BANKS[accentType].gmProgram,
    },
  ];
}

function n(
  id: string,
  trackId: string,
  midi: number,
  startBeat: number,
  durationBeats: number,
  velocity = 0.85
): JingleNote {
  return { id, trackId, midi, startBeat, durationBeats, velocity };
}

/**
 * 4 original, royalty-free Utasen starter jingles showcasing all 4 train sound banks.
 */
export const STARTER_JINGLES: JingleDocument[] = [
  // UT-01: Bright JR East SH-FM ascending Yamanote-inspired departure jingle (C Major, 126 BPM, 4 bars = 7.6s)
  {
    schemaVersion: JINGLE_SCHEMA_VERSION,
    id: "preset-ut01-morning-loop",
    stationCode: "UT-01",
    title: "朝の発車 · Morning Loop",
    subtitle: "JR-SH style bright FM arpeggio departure chime",
    bpm: 126,
    beatsPerBar: 4,
    lengthBars: 4,
    keyRoot: 0, // C
    scale: "major",
    paProfile: "platform-pa",
    origin: "manual",
    tags: ["yamanote", "sh-fm", "upbeat", "morning"],
    updatedAt: "2026-12-11T00:00:00.000Z",
    tracks: makeStandardTracks("sh-fm", "sc-mallet", "ikst-ep", "chime-pa"),
    notes: [
      // Bar 1 (Cmaj7 arpeggio lift)
      n("m1-1", "trk-lead", 67, 0.0, 0.5, 0.82),
      n("m1-2", "trk-lead", 72, 0.5, 0.5, 0.86),
      n("m1-3", "trk-lead", 76, 1.0, 0.5, 0.9),
      n("m1-4", "trk-lead", 79, 1.5, 1.0, 0.94),
      n("m1-5", "trk-lead", 76, 2.5, 0.5, 0.82),
      n("m1-6", "trk-lead", 74, 3.0, 1.0, 0.84),
      // Bar 2 (Fmaj7 -> Em7)
      n("m1-7", "trk-lead", 69, 4.0, 0.5, 0.84),
      n("m1-8", "trk-lead", 72, 4.5, 0.5, 0.86),
      n("m1-9", "trk-lead", 77, 5.0, 0.5, 0.92),
      n("m1-10", "trk-lead", 76, 5.5, 1.0, 0.9),
      n("m1-11", "trk-lead", 74, 6.5, 0.5, 0.84),
      n("m1-12", "trk-lead", 72, 7.0, 1.0, 0.82),
      // Bar 3 (Dm7 -> G7 bright turn)
      n("m1-13", "trk-lead", 74, 8.0, 0.5, 0.86),
      n("m1-14", "trk-lead", 76, 8.5, 0.5, 0.88),
      n("m1-15", "trk-lead", 79, 9.0, 0.5, 0.94),
      n("m1-16", "trk-lead", 81, 9.5, 1.0, 0.96),
      n("m1-17", "trk-lead", 79, 10.5, 0.5, 0.88),
      n("m1-18", "trk-lead", 74, 11.0, 1.0, 0.86),
      // Bar 4 (Resolved tonic C5 sparkle)
      n("m1-19", "trk-lead", 76, 12.0, 0.5, 0.9),
      n("m1-20", "trk-lead", 79, 12.5, 0.5, 0.94),
      n("m1-21", "trk-lead", 84, 13.0, 2.5, 0.98),

      // Harmony shimmer (SC-MALL)
      n("m1-h1", "trk-harm", 64, 0.0, 2.0, 0.65),
      n("m1-h2", "trk-harm", 67, 2.0, 2.0, 0.62),
      n("m1-h3", "trk-harm", 65, 4.0, 2.0, 0.66),
      n("m1-h4", "trk-harm", 64, 6.0, 2.0, 0.64),
      n("m1-h5", "trk-harm", 65, 8.0, 2.0, 0.68),
      n("m1-h6", "trk-harm", 67, 10.0, 2.0, 0.7),
      n("m1-h7", "trk-harm", 72, 13.0, 2.5, 0.78),
      n("m1-h8", "trk-harm", 76, 13.0, 2.5, 0.74),

      // Bass / chords (IKST-EP)
      n("m1-b1", "trk-bass", 48, 0.0, 3.5, 0.72),
      n("m1-b2", "trk-bass", 53, 4.0, 2.0, 0.72),
      n("m1-b3", "trk-bass", 52, 6.0, 2.0, 0.7),
      n("m1-b4", "trk-bass", 50, 8.0, 2.0, 0.72),
      n("m1-b5", "trk-bass", 55, 10.0, 2.0, 0.76),
      n("m1-b6", "trk-bass", 48, 12.0, 3.5, 0.8),

      // Bell accent on final resolution
      n("m1-a1", "trk-accent", 84, 13.0, 2.5, 0.65),
    ],
  },

  // UT-02: Warm SC-MALL Vibraphone & Celesta sunset melody (G Major, 112 BPM, 4 bars = 8.6s)
  {
    schemaVersion: JINGLE_SCHEMA_VERSION,
    id: "preset-ut02-sunset-express",
    stationCode: "UT-02",
    title: "夕暮れ急行 · Sunset Express",
    subtitle: "Toyo / Sound Canvas style warm vibraphone & celesta",
    bpm: 112,
    beatsPerBar: 4,
    lengthBars: 4,
    keyRoot: 7, // G
    scale: "major",
    paProfile: "platform-pa",
    origin: "manual",
    tags: ["chuo", "sc-mallet", "warm", "ballad"],
    updatedAt: "2026-12-11T00:00:00.000Z",
    tracks: makeStandardTracks("sc-mallet", "sh-fm", "ikst-ep", "chime-pa"),
    notes: [
      n("m2-1", "trk-lead", 71, 0.0, 0.75, 0.84),
      n("m2-2", "trk-lead", 74, 0.75, 0.75, 0.88),
      n("m2-3", "trk-lead", 78, 1.5, 1.0, 0.92),
      n("m2-4", "trk-lead", 76, 2.5, 0.75, 0.86),
      n("m2-5", "trk-lead", 74, 3.25, 0.75, 0.82),

      n("m2-6", "trk-lead", 72, 4.0, 0.75, 0.85),
      n("m2-7", "trk-lead", 71, 4.75, 0.75, 0.84),
      n("m2-8", "trk-lead", 69, 5.5, 1.5, 0.86),
      n("m2-9", "trk-lead", 71, 7.0, 1.0, 0.84),

      n("m2-10", "trk-lead", 72, 8.0, 0.5, 0.86),
      n("m2-11", "trk-lead", 74, 8.5, 0.5, 0.88),
      n("m2-12", "trk-lead", 76, 9.0, 1.0, 0.92),
      n("m2-13", "trk-lead", 78, 10.0, 1.0, 0.94),
      n("m2-14", "trk-lead", 81, 11.0, 1.0, 0.95),

      n("m2-15", "trk-lead", 79, 12.0, 3.5, 0.98),

      // Warm FM chord pad
      n("m2-h1", "trk-harm", 62, 0.0, 4.0, 0.55),
      n("m2-h2", "trk-harm", 67, 0.0, 4.0, 0.55),
      n("m2-h3", "trk-harm", 64, 4.0, 4.0, 0.55),
      n("m2-h4", "trk-harm", 69, 4.0, 4.0, 0.55),
      n("m2-h5", "trk-harm", 64, 8.0, 2.0, 0.58),
      n("m2-h6", "trk-harm", 66, 10.0, 2.0, 0.62),
      n("m2-h7", "trk-harm", 71, 12.0, 3.5, 0.68),
      n("m2-h8", "trk-harm", 74, 12.0, 3.5, 0.68),

      // Bass
      n("m2-b1", "trk-bass", 55, 0.0, 4.0, 0.72),
      n("m2-b2", "trk-bass", 52, 4.0, 2.0, 0.7),
      n("m2-b3", "trk-bass", 57, 6.0, 2.0, 0.7),
      n("m2-b4", "trk-bass", 48, 8.0, 2.0, 0.72),
      n("m2-b5", "trk-bass", 50, 10.0, 2.0, 0.74),
      n("m2-b6", "trk-bass", 55, 12.0, 3.5, 0.78),
    ],
  },

  // UT-03: Crisp modern Switch / JRE-IKST syncopated metro melody (D Major, 134 BPM, 4 bars = 7.2s)
  {
    schemaVersion: JINGLE_SCHEMA_VERSION,
    id: "preset-ut03-midnight-arcade",
    stationCode: "UT-03",
    title: "真夜中の歌線 · Midnight Metro",
    subtitle: "Modern Switch / IKST bright electric grand & marimba",
    bpm: 134,
    beatsPerBar: 4,
    lengthBars: 4,
    keyRoot: 2, // D
    scale: "major",
    paProfile: "studio",
    origin: "manual",
    tags: ["keihin", "ikst-ep", "modern", "pop"],
    updatedAt: "2026-12-11T00:00:00.000Z",
    tracks: makeStandardTracks("ikst-ep", "sh-fm", "sc-mallet", "chime-pa"),
    notes: [
      n("m3-1", "trk-lead", 74, 0.0, 0.5, 0.88),
      n("m3-2", "trk-lead", 78, 0.5, 0.5, 0.9),
      n("m3-3", "trk-lead", 81, 1.0, 0.75, 0.94),
      n("m3-4", "trk-lead", 78, 1.75, 0.75, 0.86),
      n("m3-5", "trk-lead", 76, 2.5, 0.5, 0.84),
      n("m3-6", "trk-lead", 74, 3.0, 1.0, 0.86),

      n("m3-7", "trk-lead", 71, 4.0, 0.5, 0.86),
      n("m3-8", "trk-lead", 74, 4.5, 0.5, 0.88),
      n("m3-9", "trk-lead", 79, 5.0, 0.75, 0.94),
      n("m3-10", "trk-lead", 78, 5.75, 0.75, 0.88),
      n("m3-11", "trk-lead", 76, 6.5, 1.5, 0.86),

      n("m3-12", "trk-lead", 73, 8.0, 0.5, 0.86),
      n("m3-13", "trk-lead", 76, 8.5, 0.5, 0.88),
      n("m3-14", "trk-lead", 79, 9.0, 0.5, 0.92),
      n("m3-15", "trk-lead", 81, 9.5, 0.5, 0.95),
      n("m3-16", "trk-lead", 83, 10.0, 1.0, 0.96),
      n("m3-17", "trk-lead", 81, 11.0, 1.0, 0.9),

      n("m3-18", "trk-lead", 86, 12.0, 3.0, 0.98),

      // Sparkling syncopated counter-chords
      n("m3-h1", "trk-harm", 66, 0.0, 1.5, 0.64),
      n("m3-h2", "trk-harm", 69, 2.0, 1.5, 0.64),
      n("m3-h3", "trk-harm", 67, 4.0, 1.5, 0.66),
      n("m3-h4", "trk-harm", 66, 6.0, 1.5, 0.64),
      n("m3-h5", "trk-harm", 67, 8.0, 2.0, 0.68),
      n("m3-h6", "trk-harm", 69, 10.0, 2.0, 0.72),
      n("m3-h7", "trk-harm", 74, 12.0, 3.0, 0.76),
      n("m3-h8", "trk-harm", 78, 12.0, 3.0, 0.76),

      // Bass
      n("m3-b1", "trk-bass", 50, 0.0, 4.0, 0.72),
      n("m3-b2", "trk-bass", 55, 4.0, 4.0, 0.72),
      n("m3-b3", "trk-bass", 52, 8.0, 2.0, 0.72),
      n("m3-b4", "trk-bass", 57, 10.0, 2.0, 0.76),
      n("m3-b5", "trk-bass", 50, 12.0, 3.0, 0.8),
    ],
  },

  // UT-04: Warm Shinkansen in-car mallet chime using SC-MALLET lead (F Major, 108 BPM, 3 bars = 6.7s)
  {
    schemaVersion: JINGLE_SCHEMA_VERSION,
    id: "preset-ut04-shinkansen-chime",
    stationCode: "UT-04",
    title: "新幹線チャイム · Shinkansen Chime",
    subtitle: "Tokaido/Sanyo style warm SC-MALLET vibraphone & celesta chime",
    bpm: 108,
    beatsPerBar: 4,
    lengthBars: 3,
    keyRoot: 5, // F
    scale: "major",
    paProfile: "platform-pa",
    origin: "manual",
    tags: ["shinkansen", "sc-mallet", "arrival", "in-car"],
    updatedAt: "2026-12-11T01:00:00.000Z",
    tracks: makeStandardTracks("sc-mallet", "sh-fm", "ikst-ep", "chime-pa"),
    notes: [
      n("m4-1", "trk-lead", 65, 0.0, 0.75, 0.88),
      n("m4-2", "trk-lead", 69, 0.75, 0.75, 0.9),
      n("m4-3", "trk-lead", 72, 1.5, 1.0, 0.94),
      n("m4-4", "trk-lead", 77, 2.5, 1.5, 0.98),

      n("m4-5", "trk-lead", 74, 4.0, 0.75, 0.88),
      n("m4-6", "trk-lead", 72, 4.75, 0.75, 0.86),
      n("m4-7", "trk-lead", 69, 5.5, 1.0, 0.9),
      n("m4-8", "trk-lead", 72, 6.5, 1.5, 0.92),

      n("m4-9", "trk-lead", 77, 8.0, 3.5, 1.0),

      // Warm FM harmonic sheen
      n("m4-h1", "trk-harm", 60, 0.0, 4.0, 0.6),
      n("m4-h2", "trk-harm", 62, 4.0, 1.5, 0.6),
      n("m4-h3", "trk-harm", 64, 5.5, 2.5, 0.64),
      n("m4-h4", "trk-harm", 69, 8.0, 3.5, 0.72),
      n("m4-h5", "trk-harm", 72, 8.0, 3.5, 0.72),

      // Electric grand bass foundation
      n("m4-b1", "trk-bass", 53, 0.0, 4.0, 0.7),
      n("m4-b2", "trk-bass", 58, 4.0, 1.5, 0.68),
      n("m4-b3", "trk-bass", 48, 5.5, 2.5, 0.72),
      n("m4-b4", "trk-bass", 53, 8.0, 3.5, 0.78),

      // Delicate tubular bell accent on final tonic resolution
      n("m4-a1", "trk-accent", 77, 8.0, 3.0, 0.52),
    ],
  },

  // UT-05: Resonant JR West / Osaka Loop Arrival & Platform Tubular Bell (G Major, 102 BPM, 3 bars = 7.1s)
  {
    schemaVersion: JINGLE_SCHEMA_VERSION,
    id: "preset-ut05-arrival-bell",
    stationCode: "UT-05",
    title: "接近チャイム · Platform Arrival Bell",
    subtitle: "JR West / Osaka Loop resonant tubular bell arrival alert",
    bpm: 102,
    beatsPerBar: 4,
    lengthBars: 3,
    keyRoot: 7, // G
    scale: "major",
    paProfile: "concourse",
    origin: "manual",
    tags: ["osaka", "chime-pa", "arrival", "bell"],
    updatedAt: "2026-12-11T01:00:00.000Z",
    tracks: makeStandardTracks("chime-pa", "sc-mallet", "sh-fm", "ikst-ep"),
    notes: [
      n("m5-1", "trk-lead", 67, 0.0, 1.0, 0.9),
      n("m5-2", "trk-lead", 71, 1.0, 1.0, 0.92),
      n("m5-3", "trk-lead", 74, 2.0, 1.0, 0.95),
      n("m5-4", "trk-lead", 79, 3.0, 1.5, 0.98),

      n("m5-5", "trk-lead", 76, 4.5, 0.75, 0.88),
      n("m5-6", "trk-lead", 74, 5.25, 0.75, 0.86),
      n("m5-7", "trk-lead", 71, 6.0, 1.0, 0.9),
      n("m5-8", "trk-lead", 74, 7.0, 1.0, 0.92),

      n("m5-9", "trk-lead", 79, 8.0, 3.5, 1.0),

      n("m5-h1", "trk-harm", 62, 0.0, 4.0, 0.6),
      n("m5-h2", "trk-harm", 64, 4.5, 1.5, 0.62),
      n("m5-h3", "trk-harm", 66, 6.0, 2.0, 0.65),
      n("m5-h4", "trk-harm", 71, 8.0, 3.5, 0.72),

      n("m5-b1", "trk-bass", 55, 0.0, 4.0, 0.72),
      n("m5-b2", "trk-bass", 60, 4.5, 1.5, 0.7),
      n("m5-b3", "trk-bass", 50, 6.0, 2.0, 0.74),
      n("m5-b4", "trk-bass", 55, 8.0, 3.5, 0.8),
    ],
  },
];

export function createBlankJingle(
  title = "New Departure Jingle",
  stationCode = "UT-05"
): JingleDocument {
  return {
    schemaVersion: JINGLE_SCHEMA_VERSION,
    id: `jng-${Date.now().toString(36)}`,
    stationCode,
    title,
    subtitle: "Original Utasen departure melody",
    bpm: 120,
    beatsPerBar: 4,
    lengthBars: 4,
    keyRoot: 0,
    scale: "major",
    paProfile: "platform-pa",
    origin: "manual",
    tracks: makeStandardTracks("sh-fm", "sc-mallet", "ikst-ep", "chime-pa"),
    notes: [],
    tags: ["custom"],
    updatedAt: new Date().toISOString(),
  };
}
