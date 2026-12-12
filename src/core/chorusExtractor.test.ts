import { describe, expect, it } from "vitest";
import {
  detectChorusCandidates,
  estimateKeyFromNotes,
  extractMotifFromFolder,
  parseKaramelNotes,
  parseKaramelStemFolder,
  type FolderFileInput,
  type TimedMidiNote,
} from "./chorusExtractor";
import { importKaramelMelodySnippet } from "./midiCodec";

function makeJsonFile(
  relativePath: string,
  payload: unknown
): FolderFileInput {
  const parts = relativePath.split("/");
  return {
    name: parts[parts.length - 1],
    relativePath,
    text: async () => JSON.stringify(payload),
  };
}

function makeStubAudioFile(relativePath: string): FolderFileInput {
  const parts = relativePath.split("/");
  return {
    name: parts[parts.length - 1],
    relativePath,
    text: async () => "",
  };
}

describe("parseKaramelNotes", () => {
  it("parses real Karamel melody.json [start, end, midi] tuples", () => {
    const raw = [
      [1.0, 1.5, 64],
      [0.5, 0.9, 60],
      [1.6, 2.2, 67, 100],
      [2.5, 2.5, 60], // zero-length ignored
    ];
    const parsed = parseKaramelNotes(raw);
    expect(parsed).toHaveLength(3);
    expect(parsed[0]).toEqual({ startSec: 0.5, endSec: 0.9, midi: 60, velocity: 0.85 });
    expect(parsed[1].midi).toBe(64);
    expect(parsed[2].midi).toBe(67);
    expect(parsed[2].velocity).toBeCloseTo(100 / 127, 3);
  });

  it("parses legacy object-shaped note entries", () => {
    const parsed = parseKaramelNotes([
      { start_sec: 2.0, end_sec: 2.6, pitch: 72, velocity: 0.9 },
    ]);
    expect(parsed).toHaveLength(1);
    expect(parsed[0]).toEqual({ startSec: 2.0, endSec: 2.6, midi: 72, velocity: 0.9 });
  });

  it("works cleanly inside importKaramelMelodySnippet with tuple melody.json", () => {
    const doc = importKaramelMelodySnippet(
      {
        bpm: 128,
        notes: [
          [0.0, 0.45, 55],
          [0.5, 0.95, 59],
          [1.0, 1.45, 62],
          [1.5, 2.0, 67],
        ],
      },
      { title: "Tuple Song", lengthBars: 4 }
    );
    expect(doc.bpm).toBe(128);
    expect(doc.notes).toHaveLength(4);
    expect(doc.notes.every((n) => n.midi >= 60 && n.midi <= 84)).toBe(true);
  });
});

describe("estimateKeyFromNotes", () => {
  it("detects C major from C major melodic phrase", () => {
    const notes: TimedMidiNote[] = [
      { startSec: 0, endSec: 1.0, midi: 60, velocity: 0.85 },
      { startSec: 1, endSec: 1.5, midi: 64, velocity: 0.85 },
      { startSec: 1.5, endSec: 2.5, midi: 67, velocity: 0.85 },
      { startSec: 2.5, endSec: 3.0, midi: 65, velocity: 0.85 },
      { startSec: 3.0, endSec: 3.5, midi: 64, velocity: 0.85 },
      { startSec: 3.5, endSec: 4.5, midi: 60, velocity: 0.85 },
    ];
    const est = estimateKeyFromNotes(notes);
    expect(est.keyRoot).toBe(0); // C
    expect(est.scale).toBe("major");
  });
});

describe("detectChorusCandidates", () => {
  it("ranks a repeated upper-register chorus highest via self-similarity", () => {
    // 120 BPM => 1 beat = 0.5s, 4 bars = 8.0s
    const notes: TimedMidiNote[] = [];
    const pushPattern = (
      offsetSec: number,
      pitches: number[],
      step = 0.5
    ) => {
      pitches.forEach((midi, idx) => {
        const s = offsetSec + idx * step;
        notes.push({ startSec: s, endSec: s + step * 0.8, midi, velocity: 0.85 });
      });
    };

    // Verse 1 (0..16s): lower register, gentle meandering
    pushPattern(0, [55, 57, 55, 53, 55, 57, 59, 57, 55, 53, 52, 53, 55, 55, 53, 52]);
    pushPattern(8, [53, 55, 57, 55, 53, 52, 50, 52, 53, 55, 53, 52, 50, 50, 52, 53]);

    // Chorus 1 (16..24s): bright upper-register soaring hook
    const chorusHook = [67, 72, 74, 76, 74, 72, 69, 72, 74, 76, 79, 76, 74, 72, 74, 72];
    pushPattern(16, chorusHook);

    // Verse 2 (24..40s): lower register different contour
    pushPattern(24, [52, 53, 55, 55, 53, 52, 50, 52, 55, 57, 55, 53, 52, 50, 52, 52]);
    pushPattern(32, [53, 55, 53, 52, 50, 52, 53, 55, 57, 55, 53, 52, 50, 52, 53, 55]);

    // Chorus 2 (40..48s): exact same soaring hook!
    pushPattern(40, chorusHook);

    const candidates = detectChorusCandidates({
      vocalNotes: notes,
      bpm: 120,
      durationSec: 50,
      barsPerWindow: 4,
    });

    expect(candidates.length).toBeGreaterThan(0);
    const top = candidates[0];
    expect(top.source).toBe("self-similarity");
    // Top candidate should land right on Chorus 1 (16s) or Chorus 2 (40s)
    const nearChorus1 = Math.abs(top.startSec - 16) <= 4.0;
    const nearChorus2 = Math.abs(top.startSec - 40) <= 4.0;
    expect(nearChorus1 || nearChorus2).toBe(true);
  });

  it("prioritizes explicit chorus sections when analysis.json provides them", () => {
    const notes: TimedMidiNote[] = Array.from({ length: 24 }, (_, i) => ({
      startSec: 20 + i * 0.4,
      endSec: 20 + i * 0.4 + 0.3,
      midi: 64 + (i % 5),
      velocity: 0.85,
    }));
    const candidates = detectChorusCandidates({
      vocalNotes: notes,
      bpm: 120,
      durationSec: 40,
      sections: [{ kind: "chorus", label: "Chorus 1", startSec: 20.5, endSec: 29.0 }],
    });
    expect(candidates[0].source).toBe("lyrics-section");
    expect(candidates[0].startSec).toBe(20.5);
  });
});

describe("parseKaramelStemFolder & extractMotifFromFolder", () => {
  it("parses melody.json, stem_facts.json BPM, 6-stem stems_midi.json, and extracts a chime motif", async () => {
    const files: FolderFileInput[] = [
      makeJsonFile("37/melody.json", {
        duration: 180,
        notes: [
          [40.0, 40.45, 55],
          [40.5, 40.95, 60],
          [41.0, 41.45, 64],
          [41.5, 42.0, 67],
          [42.0, 42.8, 72],
        ],
      }),
      makeJsonFile("37/stem_facts.json", {
        seconds: 182.4,
        tempo: {
          beat_this: { bpm: 132.4 },
          classic: { bpm: 132.0 },
        },
      }),
      makeJsonFile("37/stems_midi.json", {
        bpm: 132,
        tracks: {
          bass: { notes: [[40.0, 41.0, 48, 95]] },
          piano: { notes: [[40.0, 41.0, 60, 88]] },
          guitar: { notes: [[40.0, 41.0, 64, 82]] },
        },
      }),
      makeJsonFile("37/song.json", {
        song_uid: "uid-song-37",
        title: "Yamanote Sunrise",
        artist: "Utasen Band",
        sections: [{ kind: "chorus", label: "Chorus 1", start: 40.0, end: 48.0 }],
      }),
      makeStubAudioFile("37/bass.wav"),
      makeStubAudioFile("37/piano.wav"),
      makeStubAudioFile("37/guitar.wav"),
    ];

    const parsed = await parseKaramelStemFolder(files);
    expect(parsed.folderName).toBe("37");
    expect(parsed.title).toBe("Yamanote Sunrise");
    expect(parsed.artist).toBe("Utasen Band");
    expect(parsed.songUid).toBe("uid-song-37");
    expect(parsed.bpm).toBe(132);
    expect(parsed.bpmSource).toBe("stem_facts");
    expect(parsed.hasSixStemMidi).toBe(true);
    expect(parsed.hasSixStemAudio).toBe(true);
    expect(parsed.detectedFiles.melodyJson).toBe(true);
    expect(parsed.detectedFiles.stemFactsJson).toBe(true);
    expect(parsed.detectedFiles.stemsMidiJson).toBe(true);
    expect(parsed.detectedFiles.analysisOrSongJson).toBe(true);
    expect(parsed.candidates[0].source).toBe("lyrics-section");

    const jingle = extractMotifFromFolder(parsed, {
      startSec: 40.0,
      lengthBars: 4,
      soundType: "sc-mallet",
    });
    expect(jingle.bpm).toBe(132);
    expect(jingle.tracks[0].soundType).toBe("sc-mallet");
    expect(jingle.notes).toHaveLength(5);
    // Low G3 (55) should be lifted into chime register (C4-C6 = 60..84)
    expect(jingle.notes[0].midi).toBe(67);
    expect(jingle.sourceRef?.songUid).toBe("uid-song-37");
    expect(jingle.tags).toContain("6-stem-midi");
  });
});
