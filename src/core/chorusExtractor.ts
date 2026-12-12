import {
  JINGLE_SCHEMA_VERSION,
  NOTE_NAMES,
  type JingleDocument,
  type JingleNote,
  type JingleTrack,
  type ScaleId,
  type TrainSoundType,
} from "./schema";
import { TRAIN_SOUND_BANKS } from "./soundBanks";

export interface TimedMidiNote {
  startSec: number;
  endSec: number;
  midi: number;
  velocity: number;
}

export interface DetectedSection {
  kind: string;
  label: string;
  startSec: number;
  endSec: number;
}

export interface ChorusCandidate {
  id: string;
  label: string;
  source: "lyrics-section" | "self-similarity" | "high-energy";
  startSec: number;
  endSec: number;
  score: number; // 0..100
  noteCount: number;
  reason: string;
}

export interface ParsedKaramelFolder {
  folderName: string;
  title: string;
  artist: string;
  songUid?: string;
  bpm: number;
  bpmSource: "stem_facts" | "stems_midi" | "analysis" | "default";
  durationSec: number;
  estimatedKeyRoot: number;
  estimatedScale: ScaleId;
  vocalNotes: TimedMidiNote[];
  /** Present when Karamel's stems_midi.json was found */
  stemMidiTracks: Record<string, TimedMidiNote[]>;
  /** True when 6-stem instruments (bass/piano/guitar/other) are available as MIDI */
  hasSixStemMidi: boolean;
  /** True when 6-stem audio files (bass/piano/guitar/other.*) exist in the folder */
  hasSixStemAudio: boolean;
  detectedFiles: {
    melodyJson: boolean;
    stemFactsJson: boolean;
    stemsMidiJson: boolean;
    analysisOrSongJson: boolean;
  };
  sections: DetectedSection[];
  candidates: ChorusCandidate[];
}

export interface FolderFileInput {
  name: string;
  relativePath?: string;
  text: () => Promise<string>;
}

/**
 * Parses Karamel note entries in either compact tuple format
 * (`[start, end, midi]` from melody.json, `[start, end, midi, vel]` from stems_midi.json)
 * or object format (`{ start, end, midi }`).
 */
export function parseKaramelNotes(rawList: unknown): TimedMidiNote[] {
  if (!Array.isArray(rawList)) return [];
  const out: TimedMidiNote[] = [];

  for (const item of rawList) {
    if (Array.isArray(item) && item.length >= 3) {
      const startSec = Number(item[0]);
      const endSec = Number(item[1]);
      const midi = Math.round(Number(item[2]));
      const velRaw = item.length >= 4 ? Number(item[3]) : 0.85;
      const velocity =
        velRaw > 1 ? Math.min(1, velRaw / 127) : Math.max(0.1, Math.min(1, velRaw || 0.85));
      if (
        Number.isFinite(startSec) &&
        Number.isFinite(endSec) &&
        Number.isFinite(midi) &&
        endSec > startSec
      ) {
        out.push({ startSec, endSec, midi, velocity });
      }
    } else if (item && typeof item === "object") {
      const obj = item as Record<string, unknown>;
      const startSec = Number(obj.start ?? obj.start_sec ?? 0);
      const endSec = Number(
        obj.end ?? obj.end_sec ?? startSec + Number(obj.duration ?? 0.25)
      );
      const midi = Math.round(Number(obj.midi ?? obj.pitch ?? 60));
      const velRaw = Number(obj.velocity ?? 0.85);
      const velocity =
        velRaw > 1 ? Math.min(1, velRaw / 127) : Math.max(0.1, Math.min(1, velRaw || 0.85));
      if (
        Number.isFinite(startSec) &&
        Number.isFinite(endSec) &&
        Number.isFinite(midi) &&
        endSec > startSec
      ) {
        out.push({ startSec, endSec, midi, velocity });
      }
    }
  }

  out.sort((a, b) => a.startSec - b.startSec || a.midi - b.midi);
  return out;
}

// Krumhansl-Schmuckler major & minor pitch-class profiles for fast key estimation
const KS_MAJOR = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const KS_MINOR = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

export function estimateKeyFromNotes(notes: TimedMidiNote[]): {
  keyRoot: number;
  scale: ScaleId;
} {
  if (notes.length === 0) return { keyRoot: 0, scale: "major" };

  const hist = new Array<number>(12).fill(0);
  for (const n of notes) {
    const pc = ((n.midi % 12) + 12) % 12;
    hist[pc] += Math.max(0.05, n.endSec - n.startSec);
  }

  const correlate = (profile: number[], root: number): number => {
    let sum = 0;
    for (let i = 0; i < 12; i++) {
      sum += hist[(root + i) % 12] * profile[i];
    }
    return sum;
  };

  let bestScore = -Infinity;
  let bestRoot = 0;
  let bestScale: ScaleId = "major";

  for (let root = 0; root < 12; root++) {
    const maj = correlate(KS_MAJOR, root);
    if (maj > bestScore) {
      bestScore = maj;
      bestRoot = root;
      bestScale = "major";
    }
    const min = correlate(KS_MINOR, root);
    if (min > bestScore) {
      bestScore = min;
      bestRoot = root;
      bestScale = "minor";
    }
  }

  return { keyRoot: bestRoot, scale: bestScale };
}

function extractBpmFromStemFacts(facts: Record<string, unknown>): number | null {
  const tempo = facts.tempo as Record<string, unknown> | undefined;
  const candidates = [
    tempo?.bpm,
    (tempo?.beat_this as Record<string, unknown> | undefined)?.bpm,
    (tempo?.classic as Record<string, unknown> | undefined)?.bpm,
    facts.bpm,
  ];
  for (const c of candidates) {
    const n = Number(c);
    if (Number.isFinite(n) && n >= 55 && n <= 210) {
      return Math.round(n);
    }
  }
  return null;
}

function buildWindowDescriptor(
  notes: TimedMidiNote[],
  startSec: number,
  windowSec: number
): {
  noteCount: number;
  avgPitch: number;
  pitchSpan: number;
  density: number;
  intervalVec: number[];
  rhythmVec: number[];
} {
  const slice = notes.filter(
    (n) => n.startSec >= startSec - 0.04 && n.startSec < startSec + windowSec
  );
  // 25-bin signed interval histogram (-12..+12) + 16-bin rhythm grid profile
  const intervalVec = new Array<number>(25).fill(0);
  const rhythmVec = new Array<number>(16).fill(0);

  if (slice.length === 0) {
    return {
      noteCount: 0,
      avgPitch: 0,
      pitchSpan: 0,
      density: 0,
      intervalVec,
      rhythmVec,
    };
  }

  let pitchSum = 0;
  let minP = 127;
  let maxP = 0;

  for (let i = 0; i < slice.length; i++) {
    const n = slice[i];
    pitchSum += n.midi;
    if (n.midi < minP) minP = n.midi;
    if (n.midi > maxP) maxP = n.midi;

    const rel = Math.max(0, Math.min(0.999, (n.startSec - startSec) / Math.max(0.1, windowSec)));
    rhythmVec[Math.floor(rel * 16)] += 1;

    if (i > 0) {
      const diff = Math.max(-12, Math.min(12, slice[i].midi - slice[i - 1].midi));
      intervalVec[diff + 12] += 1;
    }
  }

  return {
    noteCount: slice.length,
    avgPitch: pitchSum / slice.length,
    pitchSpan: maxP - minP,
    density: slice.length / Math.max(1, windowSec),
    intervalVec,
    rhythmVec,
  };
}

function cosineSim(a: number[], b: number[]): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  if (na === 0 || nb === 0) return 0;
  return dot / (Math.sqrt(na) * Math.sqrt(nb));
}

/**
 * Ranks top chorus / hook candidates from explicit Karamel sections (when available)
 * and a beat-aligned melodic self-similarity + high-register scan over `melody.json`.
 */
export function detectChorusCandidates(params: {
  vocalNotes: TimedMidiNote[];
  bpm: number;
  durationSec: number;
  sections?: DetectedSection[];
  barsPerWindow?: number;
}): ChorusCandidate[] {
  const { vocalNotes, bpm, durationSec, sections = [], barsPerWindow = 4 } = params;
  const secPerBar = (60 / Math.max(50, bpm)) * 4;
  const windowSec = barsPerWindow * secPerBar;
  const out: ChorusCandidate[] = [];

  // 1. Explicit lyrics-derived choruses from Karamel song_analysis / song.json
  const explicitChoruses = sections.filter(
    (s) => s.kind.toLowerCase() === "chorus" && s.endSec > s.startSec
  );
  explicitChoruses.forEach((sec, idx) => {
    const slice = vocalNotes.filter(
      (n) => n.startSec >= sec.startSec && n.startSec < sec.startSec + windowSec
    );
    out.push({
      id: `cand-sec-${idx}`,
      label: sec.label || `Chorus ${idx + 1}`,
      source: "lyrics-section",
      startSec: Number(sec.startSec.toFixed(2)),
      endSec: Number(Math.min(sec.endSec, sec.startSec + windowSec).toFixed(2)),
      score: Math.max(85, 98 - idx * 3),
      noteCount: slice.length,
      reason: "Matched directly from Karamel chorus section timestamps",
    });
  });

  if (vocalNotes.length < 4 || durationSec < windowSec * 0.7) {
    if (out.length === 0 && vocalNotes.length > 0) {
      const start = vocalNotes[0].startSec;
      out.push({
        id: "cand-first",
        label: "Opening Melody",
        source: "high-energy",
        startSec: Number(start.toFixed(2)),
        endSec: Number((start + windowSec).toFixed(2)),
        score: 75,
        noteCount: vocalNotes.length,
        reason: "Short track — using first vocal phrase",
      });
    }
    return out;
  }

  // 2. Beat-aligned melodic self-similarity scan (choruses repeat & sit higher in pitch)
  const stepSec = Math.max(secPerBar * 2, 2.0);
  const firstSung = vocalNotes[0].startSec;
  const maxStart = Math.max(firstSung, durationSec - windowSec * 0.75);

  const windows: Array<{
    startSec: number;
    desc: ReturnType<typeof buildWindowDescriptor>;
  }> = [];

  for (let t = Math.max(0, firstSung - 0.1); t <= maxStart; t += stepSec) {
    const desc = buildWindowDescriptor(vocalNotes, t, windowSec);
    if (desc.noteCount >= 4) {
      windows.push({ startSec: t, desc });
    }
  }

  if (windows.length === 0) return out;

  const minAvgPitch = Math.min(...windows.map((w) => w.desc.avgPitch));
  const maxAvgPitch = Math.max(...windows.map((w) => w.desc.avgPitch));
  const pitchRange = Math.max(1, maxAvgPitch - minAvgPitch);

  const scored = windows.map((w) => {
    // Compare against non-overlapping windows at least 2.5 windows away
    let bestRepeat = 0;
    let repeatCount = 0;
    for (const other of windows) {
      if (Math.abs(other.startSec - w.startSec) < windowSec * 2.2) continue;
      const sim =
        0.65 * cosineSim(w.desc.intervalVec, other.desc.intervalVec) +
        0.35 * cosineSim(w.desc.rhythmVec, other.desc.rhythmVec);
      if (sim > bestRepeat) bestRepeat = sim;
      if (sim >= 0.72) repeatCount += 1;
    }

    const registerNorm = (w.desc.avgPitch - minAvgPitch) / pitchRange;
    // Ideal jingle density around 1.5 - 4.0 notes/sec
    const densityScore =
      w.desc.density >= 1.2 && w.desc.density <= 4.5
        ? 1.0
        : Math.max(0.25, 1.0 - Math.abs(w.desc.density - 2.6) * 0.22);
    const contourBonus = w.desc.pitchSpan >= 4 ? 1.0 : 0.6;

    const total =
      (bestRepeat * 0.52 +
        Math.min(1, repeatCount / 2) * 0.12 +
        registerNorm * 0.22 +
        densityScore * 0.14) *
      contourBonus;

    return {
      startSec: w.startSec,
      noteCount: w.desc.noteCount,
      bestRepeat,
      repeatCount,
      registerNorm,
      rawScore: total,
    };
  });

  scored.sort((a, b) => b.rawScore - a.rawScore);

  // Pick up to 4 non-overlapping candidates (avoiding duplicates with explicit choruses)
  const chosen: typeof scored = [];
  for (const item of scored) {
    if (chosen.length >= 4) break;
    const overlapsChosen = chosen.some(
      (c) => Math.abs(c.startSec - item.startSec) < windowSec * 1.4
    );
    const overlapsExplicit = out.some(
      (c) => Math.abs(c.startSec - item.startSec) < windowSec * 0.9
    );
    if (overlapsChosen || overlapsExplicit) continue;
    chosen.push(item);
  }

  chosen.forEach((item, idx) => {
    const isRepeated = item.bestRepeat >= 0.72;
    out.push({
      id: `cand-sim-${idx}`,
      label: isRepeated
        ? `Detected Chorus #${idx + 1}`
        : `High Melody Hook #${idx + 1}`,
      source: isRepeated ? "self-similarity" : "high-energy",
      startSec: Number(item.startSec.toFixed(2)),
      endSec: Number((item.startSec + windowSec).toFixed(2)),
      score: Math.max(45, Math.min(96, Math.round(item.rawScore * 100))),
      noteCount: item.noteCount,
      reason: isRepeated
        ? `Repeats across song (${Math.round(item.bestRepeat * 100)}% contour match) · upper vocal register`
        : "Strong upper-register melodic phrase with clean note density",
    });
  });

  return out;
}

/**
 * Parses an imported Karamel stem folder (`stems/<id>/` or `.karamel/songs/<uid>/`).
 */
export async function parseKaramelStemFolder(
  files: FolderFileInput[]
): Promise<ParsedKaramelFolder> {
  const byBaseName = new Map<string, FolderFileInput>();
  let folderName = "Karamel Song";

  for (const f of files) {
    const rel = (f.relativePath || f.name).replace(/\\/g, "/");
    const parts = rel.split("/").filter(Boolean);
    if (parts.length >= 2) folderName = parts[0];
    const base = parts[parts.length - 1].toLowerCase();
    // Prefer top-level files over nested .generations/ duplicates unless missing
    if (!byBaseName.has(base) || parts.length <= 2) {
      byBaseName.set(base, f);
    }
  }

  const readJson = async (key: string): Promise<Record<string, unknown> | null> => {
    const entry = byBaseName.get(key);
    if (!entry) return null;
    try {
      const parsed = JSON.parse(await entry.text());
      return parsed && typeof parsed === "object"
        ? (parsed as Record<string, unknown>)
        : null;
    } catch {
      return null;
    }
  };

  const [melodyJson, stemFactsJson, stemsMidiJson, analysisJson, songJson] =
    await Promise.all([
      readJson("melody.json"),
      readJson("stem_facts.json"),
      readJson("stems_midi.json"),
      readJson("analysis.json"),
      readJson("song.json"),
    ]);

  // Parse vocal notes (melody.json preferred, fallback to stems_midi.json vocals)
  let vocalNotes: TimedMidiNote[] = [];
  if (melodyJson?.notes) {
    vocalNotes = parseKaramelNotes(melodyJson.notes);
  }

  const stemMidiTracks: Record<string, TimedMidiNote[]> = {};
  if (stemsMidiJson?.tracks && typeof stemsMidiJson.tracks === "object") {
    for (const [trackName, trackObj] of Object.entries(
      stemsMidiJson.tracks as Record<string, { notes?: unknown }>
    )) {
      const parsed = parseKaramelNotes(trackObj?.notes);
      if (parsed.length > 0) {
        stemMidiTracks[trackName] = parsed;
      }
    }
    if (vocalNotes.length === 0 && stemMidiTracks.vocals) {
      vocalNotes = stemMidiTracks.vocals;
    }
  }

  // Detect 6-stem availability (bass, piano, guitar, other)
  const sixStemKeys = ["bass", "piano", "guitar", "other"];
  const hasSixStemMidi =
    sixStemKeys.filter((k) => (stemMidiTracks[k]?.length ?? 0) > 0).length >= 2;

  const allLowerNames = Array.from(byBaseName.keys());
  const hasSixStemAudio =
    sixStemKeys.filter((k) =>
      allLowerNames.some((n) => n.startsWith(`${k}.`) && /\.(wav|flac|ogg|opus|mp3|m4a)$/.test(n))
    ).length >= 2;

  // Determine BPM
  let bpm = 120;
  let bpmSource: ParsedKaramelFolder["bpmSource"] = "default";
  const factsBpm = stemFactsJson ? extractBpmFromStemFacts(stemFactsJson) : null;
  if (factsBpm) {
    bpm = factsBpm;
    bpmSource = "stem_facts";
  } else if (typeof stemsMidiJson?.bpm === "number" && stemsMidiJson.bpm >= 55) {
    bpm = Math.round(stemsMidiJson.bpm);
    bpmSource = "stems_midi";
  } else if (
    analysisJson?.tempo &&
    typeof (analysisJson.tempo as Record<string, unknown>).bpm === "number"
  ) {
    bpm = Math.round((analysisJson.tempo as Record<string, number>).bpm);
    bpmSource = "analysis";
  }

  // Determine duration
  const maxNoteEnd = vocalNotes.length > 0 ? vocalNotes[vocalNotes.length - 1].endSec : 0;
  const durationSec = Math.max(
    maxNoteEnd,
    Number(stemFactsJson?.seconds ?? 0) || 0,
    Number(melodyJson?.duration ?? 0) || 0,
    Number(songJson?.duration ?? 0) || 0
  );

  // Extract explicit sections if analysis.json or song.json provides them
  const rawSections =
    (analysisJson?.sections as unknown[]) ??
    (songJson?.sections as unknown[]) ??
    [];
  const sections: DetectedSection[] = [];
  if (Array.isArray(rawSections)) {
    for (const s of rawSections) {
      if (!s || typeof s !== "object") continue;
      const o = s as Record<string, unknown>;
      const startSec = Number(o.start ?? o.startSec ?? NaN);
      const endSec = Number(o.end ?? o.endSec ?? NaN);
      if (Number.isFinite(startSec) && Number.isFinite(endSec) && endSec > startSec) {
        sections.push({
          kind: String(o.kind || "part"),
          label: String(o.label || o.kind || "Section"),
          startSec,
          endSec,
        });
      }
    }
  }

  const title = String(
    songJson?.title ?? analysisJson?.title ?? `Song ${folderName}`
  ).trim();
  const artist = String(
    songJson?.artist ?? analysisJson?.artist ?? "Karamel Library"
  ).trim();
  const songUid =
    songJson?.song_uid || songJson?.songUid
      ? String(songJson.song_uid ?? songJson.songUid)
      : undefined;

  const { keyRoot, scale } = estimateKeyFromNotes(vocalNotes);
  const candidates = detectChorusCandidates({
    vocalNotes,
    bpm,
    durationSec,
    sections,
    barsPerWindow: 4,
  });

  return {
    folderName,
    title,
    artist,
    songUid,
    bpm,
    bpmSource,
    durationSec,
    estimatedKeyRoot: keyRoot,
    estimatedScale: scale,
    vocalNotes,
    stemMidiTracks,
    hasSixStemMidi,
    hasSixStemAudio,
    detectedFiles: {
      melodyJson: Boolean(melodyJson),
      stemFactsJson: Boolean(stemFactsJson),
      stemsMidiJson: Boolean(stemsMidiJson),
      analysisOrSongJson: Boolean(analysisJson || songJson),
    },
    sections,
    candidates,
  };
}

/**
 * Slices a chosen chorus/hook window out of a parsed Karamel folder into a ready-to-edit
 * 4-track JingleDocument (placing the vocal motif on Lead, ready for manual or future Idea A/B support tracks).
 */
export function extractMotifFromFolder(
  folder: ParsedKaramelFolder,
  opts: {
    startSec: number;
    lengthBars: number;
    soundType?: TrainSoundType;
    stationCode?: string;
    sectionKind?: "chorus" | "hook" | "custom";
  }
): JingleDocument {
  const bpm = Math.max(60, Math.min(200, Math.round(folder.bpm || 120)));
  const beatsPerBar = 4;
  const lengthBars = Math.max(2, Math.min(8, opts.lengthBars));
  const secPerBeat = 60 / bpm;
  const windowSec = lengthBars * beatsPerBar * secPerBeat;
  const startSec = Math.max(0, opts.startSec);
  const leadType: TrainSoundType = opts.soundType ?? "sh-fm";

  const makeTrack = (
    id: string,
    name: string,
    role: JingleTrack["role"],
    soundType: TrainSoundType,
    volume: number
  ): JingleTrack => ({
    id,
    name,
    role,
    soundType,
    sourceMode: "bank",
    volume,
    muted: false,
    solo: false,
    color: TRAIN_SOUND_BANKS[soundType].color,
    gmProgram: TRAIN_SOUND_BANKS[soundType].gmProgram,
  });

  const tracks: JingleTrack[] = [
    makeTrack("trk-lead", "Lead Melody", "lead", leadType, 0.95),
    makeTrack(
      "trk-harm",
      "Harmony / Arp",
      "harmony",
      leadType === "sc-mallet" ? "sh-fm" : "sc-mallet",
      0.7
    ),
    makeTrack("trk-bass", "Chord / Bass", "bass", "ikst-ep", 0.62),
    makeTrack("trk-accent", "Bell Accent", "accent", "chime-pa", 0.7),
  ];

  // Filter vocal notes in window and snap cleanly to 1/16 beats
  const inWindow = folder.vocalNotes.filter(
    (n) => n.startSec >= startSec - 0.04 && n.startSec < startSec + windowSec
  );

  // Align the first note cleanly if it sits right near the start edge
  const notes: JingleNote[] = [];
  const maxBeats = lengthBars * beatsPerBar;

  inWindow.forEach((rn, idx) => {
    const rawStart = Math.max(0, (rn.startSec - startSec) / secPerBeat);
    const startBeat = Math.round(rawStart * 4) / 4;
    if (startBeat >= maxBeats) return;

    const rawDur = (rn.endSec - rn.startSec) / secPerBeat;
    const durationBeats = Math.min(
      maxBeats - startBeat,
      Math.max(0.25, Math.round(rawDur * 4) / 4)
    );

    // Lift vocal pitch into crisp station chime register (C4–C6 = 60..84)
    let chimeMidi = rn.midi;
    while (chimeMidi < 60) chimeMidi += 12;
    while (chimeMidi > 84) chimeMidi -= 12;

    notes.push({
      id: `km-${Date.now().toString(36)}-${idx}`,
      trackId: "trk-lead",
      midi: chimeMidi,
      startBeat,
      durationBeats,
      velocity: Math.max(0.5, Math.min(1, rn.velocity)),
    });
  });

  const keyName = `${NOTE_NAMES[folder.estimatedKeyRoot]} ${folder.estimatedScale}`;

  return {
    schemaVersion: JINGLE_SCHEMA_VERSION,
    id: `jng-${Date.now().toString(36)}`,
    stationCode: opts.stationCode || "UT-KR",
    title: `${folder.title} · Chorus`,
    subtitle: `${folder.artist} · ${folder.hasSixStemMidi ? "6-stem MIDI ready" : "Melody motif"}`,
    bpm,
    beatsPerBar,
    lengthBars,
    keyRoot: folder.estimatedKeyRoot,
    scale: folder.estimatedScale,
    paProfile: "platform-pa",
    origin: "assisted",
    sourceRef: {
      songUid: folder.songUid,
      title: folder.title,
      artist: folder.artist,
      sectionKind: opts.sectionKind ?? "chorus",
      startSec: Number(startSec.toFixed(2)),
      endSec: Number((startSec + windowSec).toFixed(2)),
      detectedKey: keyName,
      detectedBpm: bpm,
    },
    tracks,
    notes,
    tags: [
      "karamel-chorus",
      "assisted",
      folder.hasSixStemMidi ? "6-stem-midi" : "melody-only",
    ],
    updatedAt: new Date().toISOString(),
  };
}
