# Roadmap — Utasen Jingle Studio

This roadmap traces the evolution of `utasen-jingle` from a tactile manual departure-jingle studio (v0.1) to a full Karamel-integrated personalized song-jingle pipeline (v0.4).

---

## Phase 1 — v0.1: Manual Departure Jingle Studio *(Implemented)*

- [x] **4 Train Jingle Sound Types** (`SH-FM`, `SC-MALL`, `IKST-EP`, `CHIME-PA`) backed by real multi-sampled instruments (`smplr`) + zero-latency procedural FM/mallet/bell synth fallback.
- [x] **Station PA Acoustics Bus** (`Studio`, `Platform PA`, `Concourse`) with procedural station impulse responses.
- [x] **Custom `.sf2` SoundFont & `.wav` Sample Support** so users can drop community SoundFonts (GeneralUser GS, Roland SC-55/SC-88, DX7) or raw station chime recordings.
- [x] **4-Track Piano Roll Sequencer** with ghost notes, scale guides (including Japanese Yo/In scales), transpose, undo/redo, QWERTY keyboard, and Web MIDI hardware controller support.
- [x] **Live Utasen Departure Board Preview & Rule-Based Fit Check** (5–12s window, cadence resolution, harmonic clarity, chime register, motif density).
- [x] **Export/Import & Karamel Bridge Foundations**: SMF Type 1 `.mid`, offline stereo `.wav`, `.utj.json` portable Jingle Packs, Karamel `song.json` binding import, and early Karamel `melody.json`/`stems_midi.json` snippet import.

---

## Phase 1.5 — v0.2: Durable Persistence, Standalone Disk Server & Shinkansen Fix *(Implemented)*

- [x] **Shinkansen Sound Bank Fix**: Updated `UT-04` (`Shinkansen Chime`) to use `SC-MALL` (vibraphone + celesta — authentic Tokaido/Sanyo Shinkansen chime timbre), and added `UT-05` (`Platform Arrival Bell`) to showcase `CHIME-PA` tubular bells.
- [x] **Option 1 — IndexedDB Auto-Save**: Automatic debounced persistence of live edits, last open jingle, Karamel bindings, and uploaded `.sf2` / `.wav` binary assets across page reloads (with automatic migration from v0.1 `localStorage`).
- [x] **Option 3 — Local Disk Library Server**: Shared `/api/library/*` middleware in `npm run dev` + standalone executable server (`server/libraryServer.mjs`, `npm run start -- --dir <path>`), writing atomic `library.json`, `jingles/<id>.json`, auto-synced `jingles/<id>.mid`, and `samples/*`.
- [x] **Option 5 Bridge Seam**: Typed `KaramelHostBridge` (`window.__UTASEN_KARAMEL_BRIDGE__`) in `src/core/storageAdapter.ts` so embedding inside a Karamel Utasen `.kpack` connects straight to Karamel's library without UI rewrites.

---

## Phase 2 — v0.3: Karamel Song Analysis, Keyword Matching & Chorus Motif Extractor

Goal: Connect directly to Karamel's library API & per-song artifacts (`song_analysis.json`, `melody.json`, `stems_midi.json`) so composing works seamlessly across local folders, connected USB drives, and paired shared libraries — and future songs automatically get matching jingles via keyword rules.

- [ ] **Keyword & Metadata Auto-Matching Rules (`JingleMatchRule`)**:
  - Define priority-ordered rules matching normalized song title, artist, work (anime/game/film), or tags to jingles so newly added or peer-shared songs immediately get an appropriate jingle before manual assignment.
- [ ] **Karamel Host API Library Browser (Local + USB + Paired Libraries)**:
  - Query Karamel's own local API (rather than scraping disk folders directly) so removable drives and paired shared libraries all appear seamlessly with title, artist, `song_uid`, BPM, key, and `song_analysis.json` sections.
- [ ] **Pre-Rendered `.ogg` Export Cache**:
  - Emit compact 40–80 KB `.ogg` renders beside each jingle so Utasen Light & Utasen Full can play jingles directly inside Karamel with zero background daemon and zero GPU overhead (see [`KARAMEL_INTEGRATION.md`](./KARAMEL_INTEGRATION.md)).
- [ ] **Chorus & Hook Candidate Selector**:
  - Rank 2-to-4-bar melodic windows inside the song's chorus (and signature intro/instrumental riff from `stems_midi.json`) by:
    - Repetition across chorus occurrences
    - Pitch contour memorability (clear arc, singable intervals, non-monotone)
    - Phrase boundary alignment (starts on downbeat/anacrusis, ends near bar boundary)
- [ ] **Interactive Motif Previewer**:
  - Audition top 3 candidate motifs directly through the 4 train sound banks before importing the chosen motif into the Piano Roll for manual editing.

---

## Phase 3 — v0.3: Computer-Assisted Hassha Melody Arranger

Goal: Transform a raw extracted vocal/instrumental motif into a genuinely idiomatic Japanese train station jingle — automatically or with one-click artist controls.

- [ ] **Motif Condensation & Rhythm Simplification**:
  - Snap micro-timed vocal pitch tracks (`melody.json`) into clean chime rhythms (`1/8` and `1/16` grid), removing rapid vocal vibrato/ornaments that blur on station chimes.
  - Compress or trim phrases cleanly to the **5–12 second** Utasen boarding window.
- [ ] **Idiomatic Hassha Harmonization**:
  - Infer functional chord progression from Karamel's `bass` + `piano`/`guitar` stems in `stems_midi.json`.
  - Generate companion tracks automatically:
    - Track 2 (`Harmony / Arp`): shimmering third/sixth voicings or JR-SH-style broken-chord sparkle.
    - Track 3 (`Chord / Bass`): clean open fifths / root-motion foundation.
    - Track 4 (`Bell Accent`): final cadence tubular bell / glockenspiel punctuation.
- [ ] **Resolved Station Cadence Generator**:
  - Real songs often loop mid-phrase after a chorus bar; append or adjust the final 2–4 beats into a clean resolved station cadence (`V7 -> I`, `IV -> I`, or bright JR-SH ascending tonic arpeggio).
- [ ] **Song-to-Sound-Bank Matching**:
  - Recommend the best of the 4 train sound types based on the song's tempo, mode, energy, and era:
    - Bright upbeat J-Pop / anime OP → `SH-FM` or `IKST-EP`
    - Warm ballad / city pop / jazz → `SC-MALL`
    - Epic orchestral / rock anthem / dramatic finale → `CHIME-PA`

---

## Phase 4 — v0.4: Automated Quality Critic, Batch Generation & Karamel Utasen Playback

Goal: Make personalized jingles effortless across an entire Karamel library while guaranteeing every generated jingle sounds musical and fits its song.

- [ ] **Automated Quality & Appropriateness Critic (`JingleQualityGate`)**:
  - Expand `evaluateJingleQuality()` beyond single-jingle craft rules to also score **song appropriateness**:
    - *Recognizability*: melodic similarity (contour + pitch-class n-gram overlap) against the original song's chorus.
    - *Pleasantness*: dissonance/voice-leading penalty, rhythmic balance, polyphonic density check, and spectral clarity under `platform-pa` EQ.
    - *Auto-reroll & Ranking*: generate N candidate arrangements (varying cadence, octave register, harmonization density, and sound bank), discard candidates below threshold (e.g. `< 82/100`), and present the top 3 ranked candidates to the host.
- [ ] **Batch Library Manager**:
  - Library table showing every Karamel song's jingle status (`Unassigned` / `Manual` / `Assisted` / `Auto-Verified` / `Needs Review`), one-click preview, quick swap, and batch export.
- [ ] **Native Karamel / Utasen Pack Integration**:
  - Export either lightweight `.utj.json` + `.mid` manifests or pre-rendered `.wav`/`.opus`/`.ogg` jingle assets in a pack layout that Karamel's Utasen theme plays automatically on the **Between Songs / Platform Signage** screen (`utasen-signage`) and **Up Next** board right before each song begins.
- [ ] **Optional Central / Community Jingle Lookup Provider (Opt-In, Default-Off)**:
  - Plug a remote `JingleLookupProvider` (`src/core/schema.ts`) into song preparation so opted-in hosts can ping a central jingle index by normalized `(title, artist)` only, download matching `JingleDocument` JSON (~2–5 KB), validate it via `evaluateJingleQuality()`, render `.ogg` locally, and cache it offline (respecting manual host edits and refusals).
