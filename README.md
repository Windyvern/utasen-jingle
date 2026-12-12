# Utasen Jingle Studio (`utasen-jingle`)

**発車メロディ制作スタジオ** — A MIDI composer, 4-bank Japanese train departure jingle sound engine, and Karamel jingle library manager built for **Utasen (歌線)**.

Compose authentic 5–12 second Japanese train station jingles (*hassha melody / 発車メロディ*) directly in the browser using real multi-sampled station instruments, station PA acoustics simulation, custom `.sf2` SoundFont or `.wav` sample loading, and portable Karamel song bindings.

---

## Key Features (v0.2)

- **4 Iconic Train Jingle Sound Types (`駅メロ 4系統`)**:
  1. **`SH-FM` (`JY` Yamanote Green)** — *JR East Classic FM (1989–1996, Gokan Kobo / JR-SH)*: Layered Yamaha `TX81Z` + FM Electric Piano 2 + Crystal shimmer (`smplr` real multi-samples + DX7-style FM offline synth).
  2. **`SC-MALL` (`JC` Chūō Orange)** — *Shinkansen & SC-88 Mallet (Tokaido/Sanyo Shinkansen, Toyo Media Links, Teichiku)*: Versilian Community Sample Library (VCSL) hard-mallet Vibraphone + Celesta layer.
  3. **`IKST-EP` (`JK` Keihin-Tōhoku Blue)** — *Modern Metro Ensemble (2008–present, Switch / JRE-IKST / Tokyo Metro)*: Yamaha `CP80` electric grand + Marimba + Glockenspiel sheen.
  4. **`CHIME-PA` (`JO` Osaka Loop Red)** — *Arrival & Platform Bell (JR West / Osaka Loop / Keikyu)*: VCSL Tubular Bells + Music Box chime overtones.
- **Durable Layered Persistence (Survives Reloads & Ready for Karamel)**:
  - **Option 1 — Browser IndexedDB Auto-Save**: Every edit auto-saves cleanly (debounced 350 ms) along with the last open jingle, song bindings, and uploaded `.sf2` / `.wav` binary assets.
  - **Option 3 — Local Disk Library Server**: Built into `npm run dev` (Vite middleware) and runnable standalone (`npm run start`) for desktop/executable packaging. Writes real files to disk (`library/library.json`, `library/jingles/<id>.json`, auto-synced `library/jingles/<id>.mid`, and `library/samples/*`), and accepts `--dir /path/to/karamel/.karamel/jingles` to point straight at a Karamel portable library folder.
  - **Option 5 Seam — Utasen `.kpack` Bridge**: `LibraryStorageManager` automatically detects `window.__UTASEN_KARAMEL_BRIDGE__` when embedded inside a future Karamel Utasen `.kpack`.
- **Station PA Speaker & Concourse Acoustics**: Toggle between **Studio Clean**, **Platform PA** (authentic Japanese station ceiling-speaker bandpass EQ + platform tile echo IR), and **Concourse Hall** reverb — preserved in both live playback and offline `.wav` export.
- **Custom `.sf2` SoundFont & `.wav` Sample Support**: Drop any SoundFont2 file (such as *GeneralUser GS*, *FluidR3_GM*, *Roland SC-55/SC-88 SF2*, or *DX7 SF2*) or single `.wav`/`.mp3` chime sample and assign it to any track.
- **4-Track Piano Roll Composer**:
  - Click to place notes, drag to move/resize, right-click or double-click to erase, **Shift+Click** & **marquee area drag** multi-selection (with group move/resize, `Ctrl+A`, `Ctrl+D` duplicate, `Delete`, and `ArrowUp`/`ArrowDown` transpose), ghost notes from other tracks, snap (`1/4`, `1/8`, `1/16`, `1/8T`), undo/redo, scale highlights (Major, Minor, Pentatonic, Japanese Yo/In scales).
  - Live **QWERTY keyboard** (`Z–M` = C4–B4, `Q–I` = C5–C6) and **Web MIDI hardware keyboard** input.
- **Karamel Stem Folder Import & Chorus Picker**:
  - Import a Karamel stem folder (`stems/<id>/` or `.karamel/songs/<uid>/`) directly: reads Karamel's `melody.json` (`[start, end, midi]` tuples), `stem_facts.json` (BPM), `stems_midi.json` (6-stem availability), and `analysis.json`/`song.json` (explicit chorus sections when present).
  - Automatically ranks repeated chorus/hook candidates via beat-aligned melodic self-similarity, shows a clickable full-song melody ribbon with bar/beat nudging, and lets you audition slices through any of the 4 train sound banks before loading into the Piano Roll.
- **Live Utasen Departure Board & Fit Check**:
  - Animated Utasen `発車メロディ` 5-line staff preview + live musical quality score (platform duration window, tonic/dominant cadence resolution, harmonic clarity, chime register, and rhythmic density).
- **Standard MIDI (`.mid`), Offline Stereo `.wav`, & Karamel Library Pack Export**:
  - Bidirectional SMF Type 1 (`.mid`, 480 TPQ — matching Karamel's `stem_midi.py`).
  - Bind jingles to Karamel `Song.song_uid` entries (manually or via `song.json`), extract starting motifs from Karamel `melody.json` / `stems_midi.json`, and export portable `.utj.json` packs.

---

## Open-Source Repositories Researched & Used

During project scoping, we surveyed existing open-source MIDI editors, Web Audio samplers, SoundFont engines, and Japanese train melody projects on GitHub:

| Repository | Role / License | How it informs `utasen-jingle` |
|---|---|---|
| [`danigb/smplr`](https://github.com/danigb/smplr) | Web Audio multi-sampler (MIT) | **Used directly** for built-in real sampled instruments (`TX81Z`, `CP80`, VCSL `Vibraphone` & `Tubular Bells`, FluidR3_GM `celesta`, `marimba`, `glockenspiel`, `music_box`, `electric_piano_2`, `fx_3_crystal`). |
| [`Tonejs/Midi`](https://github.com/Tonejs/Midi) | Binary SMF `.mid` parser/writer (MIT) | **Used directly** (`@tonejs/midi`) for standard `.mid` import/export compatible with Domino, MuseScore, and Karamel `stems.mid`. |
| [`spessasus/spessasynth_lib`](https://github.com/spessasus/spessasynth_lib) | Full SF2/SF3/DLS Web Audio synth (Apache-2.0) | Evaluated for heavy XG/GS playback; v0.1 uses a lightweight built-in zero-dependency SF2 RIFF parser (`src/core/sf2Parser.ts`) for clean `OfflineAudioContext` WAV rendering, with `spessasynth_lib` noted as a drop-in upgrade path for full XG SysEx modulation. |
| [`ryohey/signal`](https://github.com/ryohey/signal) | Open-source online MIDI DAW (MIT) | Reference for browser piano-roll UX patterns; `utasen-jingle` builds a focused 4-track jingle studio tailored specifically to 5–12s departure melodies and Utasen signage rather than a full general-purpose DAW. |
| [`morgansleeper/Yamanotes`](https://github.com/morgansleeper/Yamanotes) | Yamanote Line web music box | Reference for interactive station-by-station departure melody playback UI. |
| [`Caskexe/DX`](https://github.com/Caskexe/DX) | Yamaha DX7 presets converted to `.sf2` | Recommended optional `.sf2` drop-in for classic 1980s JR East FM chime authenticity. |
| [`mrbumpy409/GeneralUser-GS`](https://github.com/mrbumpy409/GeneralUser-GS) & [`nitro-shoe/sc-55-soundfont`](https://github.com/nitro-shoe/sc-55-soundfont) | Free GS & Roland SC-55 SoundFonts | Recommended optional `.sf2` drop-ins for 1990s Toyo Media Links / Teichiku / Roland Sound Canvas authenticity. |
| [`pianobooster/fluid-soundfont`](https://github.com/pianobooster/fluid-soundfont) | `FluidR3_GM.sf2` (MIT) | Open-license GM SoundFont backing `smplr` and usable offline as a local `.sf2`. |

> **Copyright note:** Official JR East / Switch / Teichiku station melody compositions are copyrighted. The 4 starter jingles bundled in `src/core/presets.ts` (`UT-01` through `UT-04`) are original royalty-free Utasen compositions inspired by those 4 historical eras.

---

## Quick Start

### Online (Zero Install)

Open the GitHub Pages deployment directly in your browser (auto-saves locally in IndexedDB):

- **https://windyvern.github.io/utasen-jingle/**

*(Repository owner one-time setup: in GitHub go to **Settings → Pages → Build and deployment → Source** and select **GitHub Actions**.)*

### Local (with Local Disk Library)

```bash
npm install
npm run dev
```

Open `http://localhost:5185` in a modern browser.

### Scripts

```bash
npm run dev      # Start Vite dev server (port 5185) with live local disk persistence (./library)
npm run build    # Type-check and build production bundle into dist/
npm run start    # Run standalone server (port 4185) serving dist/ + /api/library/*
npm test         # Run Vitest unit & disk-storage tests
```

Run the standalone server against a custom or Karamel library folder:

```bash
node server/libraryServer.mjs --dir /path/to/karamel/.karamel/jingles --port 4185
```

---

## Documentation

- [`ARCHITECTURE.md`](./ARCHITECTURE.md) — Core data schemas, audio engine layers, and Karamel integration seams.
- [`KARAMEL_INTEGRATION.md`](./KARAMEL_INTEGRATION.md) — Audit of Karamel `.kpack` sandbox constraints, Utasen Light vs. Full split, zero-daemon `.ogg` playback, keyword rules, and connected/shared library strategy.
- [`ROADMAP.md`](./ROADMAP.md) — Multi-phase roadmap from manual composition to automated chorus-to-jingle generation and quality verification.
- [`samples/README.md`](./samples/README.md) — Guide to loading external `.sf2` SoundFonts and `.wav` station chime samples.
