import { Midi } from "@tonejs/midi";
import {
  JINGLE_SCHEMA_VERSION,
  type JingleDocument,
  type JingleNote,
  type JingleTrack,
  type TrainSoundType,
} from "./schema";
import { TRAIN_SOUND_BANKS } from "./soundBanks";

const TICKS_PER_BEAT = 480;

function makeId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

/**
 * Exports a JingleDocument as a Standard MIDI File (SMF Type 1, 480 TPQ),
 * matching Karamel's stem_midi.py timing convention.
 */
export function exportJingleToMidi(doc: JingleDocument): Uint8Array {
  const midi = new Midi();
  midi.header.setTempo(doc.bpm);
  midi.header.timeSignatures.push({
    ticks: 0,
    timeSignature: [doc.beatsPerBar, 4],
    measures: 0,
  });
  midi.header.name = `${doc.stationCode} ${doc.title}`;

  const secPerBeat = 60 / Math.max(30, doc.bpm);

  doc.tracks.forEach((track, idx) => {
    const midiTrack = midi.addTrack();
    midiTrack.name = `${track.name} [${TRAIN_SOUND_BANKS[track.soundType].code}]`;
    // Avoid GM channel 9 (percussion)
    midiTrack.channel = idx >= 9 ? idx + 1 : idx;
    midiTrack.instrument.number = track.gmProgram;

    const trackNotes = doc.notes
      .filter((n) => n.trackId === track.id)
      .sort((a, b) => a.startBeat - b.startBeat || a.midi - b.midi);

    for (const note of trackNotes) {
      midiTrack.addNote({
        midi: Math.max(0, Math.min(127, Math.round(note.midi))),
        ticks: Math.max(0, Math.round(note.startBeat * TICKS_PER_BEAT)),
        durationTicks: Math.max(
          Math.round(TICKS_PER_BEAT / 16),
          Math.round(note.durationBeats * TICKS_PER_BEAT)
        ),
        velocity: Math.max(0.05, Math.min(1, note.velocity)),
        time: note.startBeat * secPerBeat,
        duration: note.durationBeats * secPerBeat,
      });
    }
  });

  return midi.toArray();
}

function guessSoundTypeFromProgram(program: number, trackIdx: number): TrainSoundType {
  if (program === 4 || program === 5 || program === 98) return "sh-fm";
  if (program === 8 || program === 11 || program === 10) return "sc-mallet";
  if (program === 12 || program === 9 || program === 0 || program === 1) return "ikst-ep";
  if (program === 14 || program === 112 || program === 13) return "chime-pa";
  const order: TrainSoundType[] = ["sh-fm", "sc-mallet", "ikst-ep", "chime-pa"];
  return order[trackIdx % order.length];
}

/**
 * Imports a Standard MIDI File (.mid) into a JingleDocument (up to 4 melodic tracks).
 * Clips or wraps length cleanly to 2-8 bars so imported motifs fit jingle composition.
 */
export function importMidiToJingle(
  data: ArrayBuffer | Uint8Array,
  filename = "Imported Jingle"
): JingleDocument {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  const midi = new Midi(bytes);
  const bpm = Math.round(midi.header.tempos[0]?.bpm || 120);
  const beatsPerBar = midi.header.timeSignatures[0]?.timeSignature?.[0] || 4;
  const ppq = midi.header.ppq || TICKS_PER_BEAT;

  const nonDrumTracks = midi.tracks
    .filter((t) => t.notes.length > 0 && t.channel !== 9)
    .slice(0, 4);

  const roles: Array<JingleTrack["role"]> = ["lead", "harmony", "bass", "accent"];
  const tracks: JingleTrack[] = [];
  const notes: JingleNote[] = [];

  let maxBeat = beatsPerBar * 4;

  nonDrumTracks.forEach((mt, idx) => {
    const soundType = guessSoundTypeFromProgram(mt.instrument.number, idx);
    const bank = TRAIN_SOUND_BANKS[soundType];
    const trackId = `trk-${idx + 1}`;

    tracks.push({
      id: trackId,
      name: mt.name?.trim() || `Track ${idx + 1}`,
      role: roles[idx] ?? "accent",
      soundType,
      sourceMode: "bank",
      volume: idx === 0 ? 0.92 : 0.72,
      muted: false,
      solo: false,
      color: bank.color,
      gmProgram: bank.gmProgram,
    });

    for (const n of mt.notes) {
      const startBeat = Math.round((n.ticks / ppq) * 16) / 16;
      const durationBeats = Math.max(
        0.125,
        Math.round((n.durationTicks / ppq) * 16) / 16
      );
      if (startBeat >= 64) continue; // Keep imported jingle bounded to 16 bars max
      maxBeat = Math.max(maxBeat, startBeat + durationBeats);
      notes.push({
        id: makeId("note"),
        trackId,
        midi: n.midi,
        startBeat,
        durationBeats,
        velocity: Math.max(0.1, Math.min(1, n.velocity || 0.8)),
      });
    }
  });

  if (tracks.length === 0) {
    const bank = TRAIN_SOUND_BANKS["sh-fm"];
    tracks.push({
      id: "trk-1",
      name: "Lead Chime",
      role: "lead",
      soundType: "sh-fm",
      sourceMode: "bank",
      volume: 0.92,
      muted: false,
      solo: false,
      color: bank.color,
      gmProgram: bank.gmProgram,
    });
  }

  const lengthBars = Math.max(
    2,
    Math.min(12, Math.ceil(maxBeat / Math.max(1, beatsPerBar)))
  );

  return {
    schemaVersion: JINGLE_SCHEMA_VERSION,
    id: makeId("jng"),
    stationCode: "UT-IM",
    title: filename.replace(/\.mid(i)?$/i, ""),
    subtitle: "Imported MIDI sequence",
    bpm: Math.max(60, Math.min(200, bpm)),
    beatsPerBar,
    lengthBars,
    keyRoot: 0,
    scale: "major",
    paProfile: "platform-pa",
    origin: "manual",
    tracks,
    notes,
    tags: ["imported-midi"],
    updatedAt: new Date().toISOString(),
  };
}

interface KaramelMelodyNote {
  midi?: number;
  pitch?: number;
  start?: number;
  start_sec?: number;
  end?: number;
  end_sec?: number;
  duration?: number;
}

/**
 * Forward-compatibility bridge: imports a Karamel `melody.json` or `stems_midi.json` snippet
 * (extracting a window starting at `offsetSec` for `windowBars` bars) as a starting motif.
 */
export function importKaramelMelodySnippet(
  rawJson: Record<string, unknown>,
  opts: {
    songUid?: string;
    title?: string;
    artist?: string;
    bpm?: number;
    offsetSec?: number;
    lengthBars?: number;
  } = {}
): JingleDocument {
  const bpm = Math.round(
    opts.bpm ??
      (typeof rawJson.bpm === "number" ? rawJson.bpm : undefined) ??
      (typeof rawJson.tempo === "number" ? rawJson.tempo : 120)
  );
  const lengthBars = opts.lengthBars ?? 4;
  const beatsPerBar = 4;
  const secPerBeat = 60 / Math.max(40, bpm);
  const windowSec = lengthBars * beatsPerBar * secPerBeat;
  const offsetSec = Math.max(0, opts.offsetSec ?? 0);

  let rawNotes: KaramelMelodyNote[] = [];
  if (Array.isArray(rawJson.notes)) {
    rawNotes = rawJson.notes as KaramelMelodyNote[];
  } else if (
    rawJson.tracks &&
    typeof rawJson.tracks === "object" &&
    Array.isArray((rawJson.tracks as Record<string, { notes?: KaramelMelodyNote[] }>).vocals?.notes)
  ) {
    rawNotes = (rawJson.tracks as Record<string, { notes: KaramelMelodyNote[] }>).vocals.notes;
  }

  const leadBank = TRAIN_SOUND_BANKS["sh-fm"];
  const track: JingleTrack = {
    id: "trk-1",
    name: "Extracted Motif",
    role: "lead",
    soundType: "sh-fm",
    sourceMode: "bank",
    volume: 0.92,
    muted: false,
    solo: false,
    color: leadBank.color,
    gmProgram: leadBank.gmProgram,
  };

  const notes: JingleNote[] = [];
  for (const rn of rawNotes) {
    const startSec = rn.start ?? rn.start_sec ?? 0;
    const endSec = rn.end ?? rn.end_sec ?? startSec + (rn.duration ?? 0.25);
    const midiVal = Math.round(rn.midi ?? rn.pitch ?? 60);
    if (startSec < offsetSec || startSec >= offsetSec + windowSec) continue;

    const startBeat = Math.round(((startSec - offsetSec) / secPerBeat) * 4) / 4;
    const durationBeats = Math.max(
      0.25,
      Math.round(((endSec - startSec) / secPerBeat) * 4) / 4
    );

    // Lift low vocal pitches into bright chime register (C4-C6)
    let chimeMidi = midiVal;
    while (chimeMidi < 60) chimeMidi += 12;
    while (chimeMidi > 88) chimeMidi -= 12;

    notes.push({
      id: makeId("note"),
      trackId: track.id,
      midi: chimeMidi,
      startBeat,
      durationBeats,
      velocity: 0.85,
    });
  }

  return {
    schemaVersion: JINGLE_SCHEMA_VERSION,
    id: makeId("jng"),
    stationCode: "UT-KR",
    title: opts.title ? `${opts.title} (Motif)` : "Karamel Motif",
    subtitle: opts.artist || "Extracted from Karamel analysis",
    bpm,
    beatsPerBar,
    lengthBars,
    keyRoot: 0,
    scale: "major",
    paProfile: "platform-pa",
    origin: "assisted",
    sourceRef: {
      songUid: opts.songUid,
      title: opts.title,
      artist: opts.artist,
      sectionKind: "chorus",
      startSec: offsetSec,
      endSec: offsetSec + windowSec,
      detectedBpm: bpm,
    },
    tracks: [track],
    notes,
    tags: ["karamel-motif", "assisted"],
    updatedAt: new Date().toISOString(),
  };
}
