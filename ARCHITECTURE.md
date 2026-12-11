# Architecture — Utasen Jingle Studio

`utasen-jingle` is designed as a modular local-first browser studio whose core domain layer (`src/core/`) is completely decoupled from the React UI (`src/components/`). Every data contract is versioned and shaped to evolve seamlessly from **manual jingle composition (v0.1)** into **computer-assisted & automated song-to-jingle generation for Karamel libraries (v0.2–v0.4)**.

---

## High-Level Module Map

```text
utasen-jingle/
├── server/
│   ├── libraryStoreNode.mjs   # Atomic Node.js disk store (library.json, jingles/*.json + *.mid, samples/)
│   ├── httpHandler.mjs        # Shared `/api/library/*` HTTP middleware (Vite dev + standalone)
│   └── libraryServer.mjs      # Standalone executable server serving dist/ + /api/library/*
├── src/core/
│   ├── schema.ts              # Versioned JingleDocument, JingleLibraryPack, & Generator plugin seams
│   ├── soundBanks.ts          # 4 train jingle sound families (SH-FM, SC-MALL/Shinkansen, IKST-EP, CHIME-PA)
│   ├── sf2Parser.ts           # Pure-TS SoundFont2 (RIFF/sfbk) parser for custom .sf2 banks
│   ├── soundEngine.ts         # Hybrid Web Audio engine (smplr + FM/mallet synth + SF2 + WAV + PA bus + Offline WAV)
│   ├── midiCodec.ts           # SMF Type 1 (.mid, 480 TPQ) codec + Karamel melody.json / stems_midi.json bridge
│   ├── analyzer.ts            # Live Jingle Quality & Fit Evaluator (rule-based critic)
│   ├── presets.ts             # 5 original Utasen starter jingles (UT-01..UT-05)
│   ├── libraryStore.ts        # Pack (.utj.json) & Karamel song.json metadata codecs
│   ├── idbStorage.ts          # Option 1: Browser IndexedDB store (jingles, assignments, active draft, .sf2/.wav binaries)
│   └── storageAdapter.ts      # Unified LibraryStorageManager (Option 1 IDB + Option 3 Disk API + Option 5 .kpack seam)
└── src/components/
    ├── PianoRoll.tsx          # Interactive multi-track piano roll + ghost notes + live keyboard
    ├── SoundBankRack.tsx      # Track mixer, 4 train sound cards, PA acoustics, .sf2/.wav loader
    ├── UtasenPreviewBoard.tsx # Live Utasen departure signage preview + Fit Check panel
    └── LibraryPanel.tsx       # Saved jingles, Karamel song_uid bindings, pack & Karamel JSON bridges
```

---

## 0. Layered Persistence Path (Option 1 → Option 3 → Option 5)

`LibraryStorageManager` (`src/core/storageAdapter.ts`) decouples the UI from where files live so the exact same app runs in a static browser, as a standalone desktop executable, or embedded inside a Karamel Utasen `.kpack`:

| Step | Mode | Storage Backend | Portable Folder / Contract |
|---|---|---|---|
| **Option 1** | `idb` | Browser **IndexedDB** (`utasen-jingle-db`) | Auto-saves edits (350 ms debounce), last open jingle, assignments, and binary `.sf2`/`.wav` assets. Migrates v0.1 `localStorage` automatically. |
| **Option 3** | `disk+idb` | Local **`/api/library/*`** server (`server/libraryServer.mjs` or Vite dev middleware) + IDB mirror | Atomic disk layout: `<dir>/library.json`, `<dir>/jingles/<id>.json`, auto-synced `<dir>/jingles/<id>.mid`, `<dir>/samples/*`. Supports `--dir <karamel>/.karamel/jingles`. |
| **Option 5** | `karamel-kpack` | Karamel host bridge (`window.__UTASEN_KARAMEL_BRIDGE__`) or Karamel backend endpoint | Same `JingleDocument` + `Song.song_uid` binding schema; zero UI changes required when embedded in an Utasen `.kpack`. |

---

## 1. Core Data Contracts (`src/core/schema.ts`)

### `JingleDocument` (`schemaVersion: 1`)
A self-contained, deterministic musical document:
- **Identity & Utasen signage**: `id`, `stationCode` (`UT-01`), `title`, `subtitle`, `tags`.
- **Musical frame**: `bpm`, `beatsPerBar`, `lengthBars`, `keyRoot` (`0..11`), `scale`, `paProfile`.
- **Tracks (`tracks[]`)**: Up to 4 role-typed tracks (`lead`, `harmony`, `bass`, `accent`), each independently routable to:
  - `sourceMode: "bank"` → one of the 4 built-in train sound types (`sh-fm`, `sc-mallet`, `ikst-ep`, `chime-pa`)
  - `sourceMode: "sf2"` → a specific `bank:program` preset inside a loaded `.sf2` SoundFont
  - `sourceMode: "sample"` → a user-dropped `.wav`/`.mp3` pitched sample
- **Notes (`notes[]`)**: Beat-quantized MIDI note events (`midi`, `startBeat`, `durationBeats`, `velocity`).
- **Provenance (`origin` & `sourceRef`)**:
  - `origin`: `"manual" | "assisted" | "generated"`
  - `sourceRef`: Optional link to Karamel's `Song.song_uid`, song title/artist, extracted section (`chorus`, `hook`, `intro`, `bridge`), time window (`startSec..endSec`), and detected key/BPM.

### `JingleLibraryPack` (`format: "utasen-jingle-pack"`, `schemaVersion: 1`)
Portable `.utj.json` export bundle containing:
- `jingles: JingleDocument[]`
- `assignments: JingleAssignment[]` — explicit bindings from Karamel `Song.song_uid` to a `jingleId`, `stationCode`, and `lineColor`.

This mirrors Karamel's own portable library export (`karaoke_backend/portable_export.py`), where songs are keyed by permanent `Song.song_uid` rather than transient database row IDs or file paths.

---

## 2. Hybrid Sound Engine (`src/core/soundEngine.ts`)

Japanese departure jingles require authentic timbre **and** reliable offline rendering. `TrainSoundEngine` solves both with a layered backend:

1. **Real Multi-Sampled Layer (`smplr`)**:
   - Each of the 4 train sound banks maps to curated layered multi-sampled instruments (`TX81Z`, `CP80`, VCSL `Vibraphone - Hard Mallets`, VCSL `Tubular Bells 1`, FluidR3_GM `electric_piano_2`, `fx_3_crystal`, `celesta`, `marimba`, `glockenspiel`, `music_box`).
   - Loaded lazily on first play or explicit preload, with an offline timeout guard.
2. **Zero-Latency Procedural Fallback & Offline Renderer**:
   - Four custom Web Audio synthesis voices faithfully model the exact acoustic signatures of each era (DX7 14:1 tine FM, vibraphone 4:1 bar + motor tremolo + celesta, CP80 + woody marimba transient + glockenspiel ping, and inharmonic tubular bell partials).
   - Used immediately before CDN samples finish loading, when offline, or inside `OfflineAudioContext` for deterministic `.wav` export.
3. **Custom `.sf2` SoundFont & `.wav` Pitch Sampler**:
   - `src/core/sf2Parser.ts` parses standard RIFF/sfbk `.sf2` files directly into `AudioBuffer` zones (supporting key ranges, root pitch, tuning, attenuation, loops, and release envelopes) — working identically in live playback and offline `.wav` export.
4. **Station PA Acoustics Bus**:
   - Every track routes through a master bus with selectable `PAProfile`:
     - `studio`: flat + light studio room IR
     - `platform-pa`: 270 Hz HPF + 2.9 kHz presence peak (+5.2 dB) + 6.6 kHz LPF + platform tile reflection IR
     - `concourse`: wide 2.1s underground station concourse reverb

---

## 3. Forward-Compatible Song-to-Jingle Seams

`src/core/schema.ts` and `src/core/analyzer.ts` already define the typed interfaces required by the long-term chorus-to-jingle pipeline:

```text
Karamel Song Artifacts                 utasen-jingle Pipeline (v0.2–v0.4)
──────────────────────                 ──────────────────────────────────
song_analysis.json (sections, key) ──► 1. ExtractedSongFeatures (chorus/hook window)
melody.json (vocal pitch track)    ──► 2. MotifSelector (salient 2–4 bar phrase)
stems_midi.json (bass/piano/drums) ──► 3. JingleGeneratorPipeline (hassha arrangement
                                          + sound-bank selection + cadence closure)
                                   ──► 4. evaluateJingleQuality() Quality Gate
                                          (reject/re-roll clunky outputs)
                                   ──► 5. JingleDocument (origin: "assisted"|"generated")
                                          + JingleAssignment (bound to Song.song_uid)
```

Because both manual compositions and future generated jingles produce the exact same `JingleDocument` structure:
- Any computer-generated jingle opens directly in the **Piano Roll** for human polish.
- The **Library & Karamel Bindings** manager treats manual, assisted, and generated jingles uniformly.
- Export to `.mid`, `.wav`, and `.utj.json` works unchanged across every phase.

---

## 4. Pluggable Jingle Lookup Chain (`JingleLookupProvider` Seam)

`src/core/schema.ts` defines `SongLookupKey`, `JingleMatchRule`, `JingleLookupMatch`, and `JingleLookupProvider` so resolving a song to its jingle during preparation or playback follows a clean, ordered provider chain without coupling the UI or playback engine to any backend:

```text
Song Preparation / Pre-Song Cue (title + artist + song_uid)
   │
   ├─► 1. Local Exact Binding      (song_uid -> JingleAssignment)
   ├─► 2. Local Rule Matcher       (normalized title/artist/work -> JingleMatchRule)
   ├─► 3. Remote Central Library   (FUTURE · strictly opt-in, default-off)
   │        └─ Sends ONLY normalized title + artist (never library/singer/host data)
   │        └─ Returns compact JingleDocument JSON (~2–5 KB) -> cached locally
   ├─► 4. On-Device Generator      (FUTURE · JingleGeneratorPipeline from chorus)
   └─► 5. Utasen Default .ogg Cue  (guaranteed zero-latency fallback)
```

Because `JingleDocument` is tiny, self-contained symbolic MIDI/bank JSON (2–5 KB per jingle, no audio binaries), a future central/community jingle library can even be hosted as a static read-only index and synthesized/rendered to `.ogg` locally on the user's machine. Any fetched jingle is cached locally and treated as a host-approvable proposal (never overwriting a host's manual edit or refusal).
