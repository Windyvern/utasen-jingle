import { describe, expect, it } from "vitest";
import { evaluateJingleQuality } from "./analyzer";
import { migrateStarterPresets } from "./idbStorage";
import {
  parseKaramelSongMetadata,
  parseLibraryPack,
  SAMPLE_ASSIGNMENTS,
  serializeLibraryPack,
} from "./libraryStore";
import {
  exportJingleToMidi,
  importKaramelMelodySnippet,
  importMidiToJingle,
} from "./midiCodec";
import { createBlankJingle, STARTER_JINGLES } from "./presets";
import { buildSongLookupKey, normalizeLookupText } from "./schema";
import { parseSF2 } from "./sf2Parser";
import { TRAIN_SOUND_BANK_LIST } from "./soundBanks";

describe("Utasen Jingle Studio core", () => {
  it("exposes 4 distinct Japanese train jingle sound banks with Shinkansen on sc-mallet", () => {
    expect(TRAIN_SOUND_BANK_LIST).toHaveLength(4);
    const ids = new Set(TRAIN_SOUND_BANK_LIST.map((b) => b.id));
    expect(ids).toEqual(new Set(["sh-fm", "sc-mallet", "ikst-ep", "chime-pa"]));

    const shinkansen = STARTER_JINGLES.find(
      (j) => j.id === "preset-ut04-shinkansen-chime"
    );
    expect(shinkansen).toBeDefined();
    expect(shinkansen!.tracks[0].soundType).toBe("sc-mallet");

    const arrivalBell = STARTER_JINGLES.find(
      (j) => j.id === "preset-ut05-arrival-bell"
    );
    expect(arrivalBell).toBeDefined();
    expect(arrivalBell!.tracks[0].soundType).toBe("chime-pa");

    // Verify v0.1 untouched Shinkansen preset migrates automatically to sc-mallet
    const legacyV01 = {
      ...shinkansen!,
      updatedAt: "2026-12-11T00:00:00.000Z",
      tracks: shinkansen!.tracks.map((t, i) =>
        i === 0 ? { ...t, soundType: "chime-pa" as const } : t
      ),
    };
    const migrated = migrateStarterPresets([legacyV01]);
    expect(migrated[0].tracks[0].soundType).toBe("sc-mallet");
    expect(migrated.some((j) => j.id === "preset-ut05-arrival-bell")).toBe(true);
  });

  it("round-trips a multi-track jingle through Standard MIDI File (.mid)", () => {
    const src = STARTER_JINGLES[0];
    const midiBytes = exportJingleToMidi(src);
    expect(midiBytes.byteLength).toBeGreaterThan(64);
    // Standard MIDI header magic "MThd"
    expect(String.fromCharCode(...midiBytes.slice(0, 4))).toBe("MThd");

    const imported = importMidiToJingle(midiBytes, "UT-01.mid");
    expect(imported.bpm).toBe(src.bpm);
    expect(imported.tracks.length).toBeGreaterThanOrEqual(3);
    expect(imported.notes.length).toBe(src.notes.length);
  });

  it("extracts a chime-register motif from Karamel melody.json / stems_midi.json", () => {
    const mockStemsMidi = {
      bpm: 128,
      tracks: {
        vocals: {
          notes: [
            { midi: 52, start_sec: 30.0, end_sec: 30.5 },
            { midi: 55, start_sec: 30.5, end_sec: 31.0 },
            { midi: 57, start_sec: 31.0, end_sec: 31.5 },
            { midi: 60, start_sec: 31.5, end_sec: 32.5 },
          ],
        },
      },
    };
    const doc = importKaramelMelodySnippet(mockStemsMidi, {
      songUid: "song-abc-123",
      title: "Midnight Ginza",
      artist: "Sakura Chroma",
      offsetSec: 30.0,
      lengthBars: 4,
    });
    expect(doc.origin).toBe("assisted");
    expect(doc.sourceRef?.songUid).toBe("song-abc-123");
    expect(doc.notes).toHaveLength(4);
    // Low vocal notes should be octave-lifted into bright chime range (>= 60)
    expect(doc.notes.every((n) => n.midi >= 60 && n.midi <= 88)).toBe(true);
  });

  it("scores starter jingles as station-ready and flags empty/clashing drafts", () => {
    for (const preset of STARTER_JINGLES) {
      const report = evaluateJingleQuality(preset);
      expect(report.overallScore).toBeGreaterThanOrEqual(80);
      expect(report.verdict).toBe("ready");
    }

    const blank = createBlankJingle();
    const emptyReport = evaluateJingleQuality(blank);
    expect(emptyReport.verdict).toBe("draft");
    expect(emptyReport.overallScore).toBe(0);

    // Dissonant minor-second clash & unresolved non-chord ending
    const messy = createBlankJingle("Clash Test");
    messy.lengthBars = 1;
    messy.bpm = 160;
    messy.notes = [
      { id: "c1", trackId: "trk-lead", midi: 60, startBeat: 0, durationBeats: 1, velocity: 0.9 },
      { id: "c2", trackId: "trk-harm", midi: 61, startBeat: 0, durationBeats: 1, velocity: 0.9 },
      { id: "c3", trackId: "trk-lead", midi: 66, startBeat: 1, durationBeats: 1, velocity: 0.9 },
    ];
    const messyReport = evaluateJingleQuality(messy);
    expect(messyReport.overallScore).toBeLessThan(75);
    expect(messyReport.suggestions.length).toBeGreaterThan(0);
  });

  it("serializes and parses portable Utasen Jingle Packs and Karamel song.json metadata", () => {
    const json = serializeLibraryPack({
      jingles: STARTER_JINGLES,
      assignments: SAMPLE_ASSIGNMENTS,
    });
    const parsed = parseLibraryPack(json);
    expect(parsed.format).toBe("utasen-jingle-pack");
    expect(parsed.jingles).toHaveLength(STARTER_JINGLES.length);
    expect(parsed.assignments).toHaveLength(SAMPLE_ASSIGNMENTS.length);

    const karamelSongJson = JSON.stringify({
      song_uid: "uid-9942",
      title: "Yamanote Breeze",
      artist: "Chroma Line",
    });
    const refs = parseKaramelSongMetadata(karamelSongJson);
    expect(refs).toEqual([
      { songUid: "uid-9942", title: "Yamanote Breeze", artist: "Chroma Line" },
    ]);

    // Multilingual lookup key normalization (EN/FR/JP full-width -> NFKC)
    expect(normalizeLookupText("　東京　Love-Story!! (2024) ")).toBe(
      "東京 love story 2024"
    );
    const key = buildSongLookupKey("ミッドナイト・銀座", "Sakura Chroma", {
      songUid: "uid-9942",
    });
    expect(key.normalizedTitle).toBe("ミッドナイト 銀座");
    expect(key.normalizedArtist).toBe("sakura chroma");
    expect(key.songUid).toBe("uid-9942");
  });

  it("rejects non-SF2 buffers cleanly in parseSF2", () => {
    const bad = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]).buffer;
    expect(() => parseSF2(bad)).toThrow(/Invalid SF2/i);
  });

  it("parses a valid RIFF/sfbk SoundFont2 preset, keyzone, and PCM sample", () => {
    const writeStr = (v: DataView, off: number, s: string) => {
      for (let i = 0; i < s.length; i++) v.setUint8(off + i, s.charCodeAt(i));
    };
    const makeChunk = (id: string, body: Uint8Array): Uint8Array => {
      const pad = body.length % 2;
      const out = new Uint8Array(8 + body.length + pad);
      const dv = new DataView(out.buffer);
      writeStr(dv, 0, id);
      dv.setUint32(4, body.length, true);
      out.set(body, 8);
      return out;
    };
    const makeList = (listType: string, chunks: Uint8Array[]): Uint8Array => {
      const total = 4 + chunks.reduce((a, c) => a + c.length, 0);
      const body = new Uint8Array(total);
      const dv = new DataView(body.buffer);
      writeStr(dv, 0, listType);
      let p = 4;
      for (const c of chunks) {
        body.set(c, p);
        p += c.length;
      }
      return makeChunk("LIST", body);
    };

    // 1. INFO/INAM
    const inamBody = new TextEncoder().encode("Utasen Test SF2\0");
    const infoList = makeList("INFO", [makeChunk("INAM", inamBody)]);

    // 2. sdta/smpl (16 samples of PCM)
    const smplBody = new Uint8Array(32);
    const smplDv = new DataView(smplBody.buffer);
    smplDv.setInt16(0, 12000, true);
    smplDv.setInt16(2, -12000, true);
    const sdtaList = makeList("sdta", [makeChunk("smpl", smplBody)]);

    // 3. pdta chunks
    const phdr = new Uint8Array(38 * 2);
    const phdrDv = new DataView(phdr.buffer);
    writeStr(phdrDv, 0, "Station Chime");
    phdrDv.setUint16(20, 11, true); // program 11
    phdrDv.setUint16(22, 0, true); // bank 0
    phdrDv.setUint16(24, 0, true); // bag 0
    writeStr(phdrDv, 38, "EOP");
    phdrDv.setUint16(38 + 24, 1, true);

    const pbag = new Uint8Array(4 * 2);
    const pbagDv = new DataView(pbag.buffer);
    pbagDv.setUint16(0, 0, true);
    pbagDv.setUint16(4, 1, true);

    const pgen = new Uint8Array(4);
    const pgenDv = new DataView(pgen.buffer);
    pgenDv.setUint16(0, 41, true); // GEN_INSTRUMENT
    pgenDv.setUint16(2, 0, true);

    const inst = new Uint8Array(22 * 2);
    const instDv = new DataView(inst.buffer);
    writeStr(instDv, 0, "ChimeInst");
    instDv.setUint16(20, 0, true);
    writeStr(instDv, 22, "EOI");
    instDv.setUint16(22 + 20, 1, true);

    const ibag = new Uint8Array(4 * 2);
    const ibagDv = new DataView(ibag.buffer);
    ibagDv.setUint16(0, 0, true);
    ibagDv.setUint16(4, 2, true);

    const igen = new Uint8Array(4 * 2);
    const igenDv = new DataView(igen.buffer);
    igenDv.setUint16(0, 43, true); // GEN_KEY_RANGE
    igenDv.setUint16(2, 36 | (96 << 8), true);
    igenDv.setUint16(4, 53, true); // GEN_SAMPLE_ID
    igenDv.setUint16(6, 0, true);

    const shdr = new Uint8Array(46 * 2);
    const shdrDv = new DataView(shdr.buffer);
    writeStr(shdrDv, 0, "ChimeC4");
    shdrDv.setUint32(20, 0, true); // start
    shdrDv.setUint32(24, 16, true); // end
    shdrDv.setUint32(36, 44100, true); // sampleRate
    shdrDv.setUint8(40, 60); // C4
    writeStr(shdrDv, 46, "EOS");

    const pdtaList = makeList("pdta", [
      makeChunk("phdr", phdr),
      makeChunk("pbag", pbag),
      makeChunk("pgen", pgen),
      makeChunk("inst", inst),
      makeChunk("ibag", ibag),
      makeChunk("igen", igen),
      makeChunk("shdr", shdr),
    ]);

    const sfbkTotal = 4 + infoList.length + sdtaList.length + pdtaList.length;
    const file = new Uint8Array(8 + sfbkTotal);
    const fileDv = new DataView(file.buffer);
    writeStr(fileDv, 0, "RIFF");
    fileDv.setUint32(4, sfbkTotal, true);
    writeStr(fileDv, 8, "sfbk");
    let offset = 12;
    for (const part of [infoList, sdtaList, pdtaList]) {
      file.set(part, offset);
      offset += part.length;
    }

    const parsed = parseSF2(file.buffer);
    expect(parsed.name).toBe("Utasen Test SF2");
    expect(parsed.samples).toHaveLength(1);
    expect(parsed.samples[0].sampleRate).toBe(44100);
    expect(parsed.pcmData[0]).toBe(12000);
    expect(parsed.presets).toHaveLength(1);
    expect(parsed.presets[0].key).toBe("000:011");
    expect(parsed.presets[0].name).toBe("Station Chime");
    expect(parsed.presets[0].zones[0].keyLow).toBe(36);
    expect(parsed.presets[0].zones[0].keyHigh).toBe(96);
  });
});
