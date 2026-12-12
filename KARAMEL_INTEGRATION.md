# Karamel & Utasen `.kpack` Integration Analysis

This document records the exact constraints of Karamel's `.kpack` sandbox (audited against `karaoke_backend/packs/`) and lays out the architectural design for **Utasen Light** vs. **Utasen Full**, silent/zero-overhead jingle playback, keyword/rule matching for future songs, and multi-source library support (local folders, connected USB drives, and paired shared libraries).

---

## 1. Audit: What Karamel's `.kpack` System Supports Today

Based on `karaoke_backend/packs/{contracts.py, sandbox.py, sanitizer.py, store.py, manifest.py}`:

### Available Today (Zero Karamel Core Changes)
- **Pad Feature Screen (`pad.feature` under "More & games")** via `ui:feature-tab` + `run:script`:
  - Runs inside `<iframe sandbox="allow-scripts">` (`FEATURE_FRAME_HTML`).
  - Has DOM + Web Audio API (`AudioContext` is allowed) and up to `MAX_FEATURE_SCREEN_ASSETS = 32` bundled audio/image blobs via `k.feature.asset(path)`.
- **Library Titles (`read:library-titles`)**:
  - `k.feature.titles()` reads song titles, artists, and IDs (up to `MAX_FEATURE_TITLES = 50` per call; no audio files, lyrics, or paths).
- **Persistent Pack KV Store (`storage:pack`)**:
  - `k.store` persists up to **1 MiB / 256 keys** in `kv/<key>.json` on the main computer (currently exposed to the TV Worker).
- **Static TV SFX Cues (`audio:sfx`)**:
  - `k.sound(cue)` triggers the 13 fixed `SFX_CUES` (`boot.chime`, `queue.next`, `splash.in`, `transition.between`, etc.) from pre-packaged `.ogg`/`.wav`/`.mp3` files declared in `pack.json`.

### Exact Blockers Preventing Drop-In Embedding As-Is
1. **TV cannot play custom or per-song jingles:**
   - TV pack scripts execute in a Web Worker (`FRAME_HTML`) with **no `AudioContext`** and can only trigger the 13 static `SFX_CUES`. There is no API yet to play a per-song jingle `.ogg` or synthesize a custom note sequence on `tv.up-next` / `tv.between`.
2. **Pad Feature Screens cannot access `k.store` directly:**
   - `FEATURE_SCREEN_METHODS` omits `store.get/set/remove/keys`; only ephemeral 64 KiB room state (`k.feature.state`) is exposed directly to pad screens.
3. **Strict Sandbox CSP & Asset Caps:**
   - `connect-src 'none'` and stripped `fetch`/`indexedDB`/`localStorage` block online `smplr` sample CDN fetches and local HTTP calls.
   - `MAX_FEATURE_SCREEN_BYTES = 256 KiB` (current full React + Lucide + MIDI studio bundle is ~303 KiB).
   - `sanitizer.py` allows `.ogg`/`.wav`/`.mp3`/`.json`/`.js`, **not** `.sf2` or `.mid`.
   - `Permissions-Policy` sets `midi=()`, disabling hardware Web MIDI controllers inside the iframe.
4. **No Arbitrary-Song Analysis Read (for Phase 2–4 Chorus Generation):**
   - `read:library-titles` does not expose `song_analysis.json`, `melody.json`, or `stems_midi.json` for arbitrary library songs (`k.melody()` only reads the currently playing song on the TV).

---

## 2. Product Tiers: Utasen Light vs. Utasen Full

Splitting Utasen into two clean tiers keeps the default install instant and zero-overhead while enabling the full personalized jingle experience opt-in:

| Capability | **Utasen Light** (`.kpack` only) | **Utasen Full** (`.kpack` + Jingle Library & Studio) |
|---|---|---|
| **Install footprint** | Single `.kpack` archive | `.kpack` + opt-in prompt to install/enable Utasen Jingle Library & Studio |
| **Default jingles** | Pre-rendered `.ogg` cues (`queue.next`, `splash.in`, `transition.between`) — zero CPU/GPU cost | Pre-rendered `.ogg` per-song & per-rule jingles — **zero background daemon required during singing** |
| **Per-song personalization** | Fixed station cues per event | Exact `song_uid` binding + keyword/rule auto-matching + future chorus-to-jingle generator |
| **Studio / Composer UI** | Not included | Launched **only on demand** from **More & games → Utasen Jingle Composer** |
| **Karamel core changes** | **None** | Minimal host seams (see §5) |

---

## 3. Solving the "Silent Background App" & Connected/Shared Library Concerns

### Concern A: Background Resource Usage & GPU Contention
Running a permanently resident background app just to play 6-second station jingles adds unnecessary RAM, port management, and lifecycle fragility.

**Recommended approach — Zero-Daemon Playback + On-Demand Studio:**
- **During a karaoke session (Playback):** Karamel itself plays pre-rendered `.ogg` jingles (typically 40–80 KB for a 7-second stereo clip) directly through Karamel's existing TV audio bus and limiter.
  - **0 background processes**, **0 GPU usage**, **0 extra memory**, no audio device contention with stage video/shaders.
- **When composing or generating (Authoring):** Clicking **Utasen Jingle Composer** in **More & games** launches the standalone studio (or opens the bundled desktop module) **on demand**. When the host saves a jingle, the studio writes:
  1. Editable source (`jingles/<id>.json` + `<id>.mid`)
  2. Ready-to-play rendered audio (`rendered/<id>.ogg`)
  3. Updated binding & keyword rule table (`library.json`)
  When the host closes the studio, the process exits cleanly.
- **Future Chorus-to-Jingle Generation:** Runs on CPU (NumPy/JS analysis + offline synthesis takes milliseconds to a couple seconds, never touches the GPU) and only runs on explicit host action or idle background queue — never competing with live stage rendering.

### Concern B: Connected Drives, Removable Libraries & Paired Shared Libraries
If the standalone studio tries to read `.karamel/` directories directly from disk, it will miss or break on:
- Removable USB drives (changing mount points or unplugged drives)
- Read-only / synced folders
- **Paired / Shared Peer Libraries** (`karaoke_backend/peer_library/`), whose songs live on another computer over mutual TLS and have no local files until imported.

**Recommended solution — Karamel as the Single Library Broker:**
1. **Never scrape Karamel's disk folders or SQLite directly.** Instead, the standalone studio queries **Karamel's own local host API** (same localhost, host-authenticated). Because Karamel already aggregates local songs, mounted library folders, USB drives, and paired peer libraries behind one catalogue, the studio automatically sees every reachable song uniformly.
2. **Three-Tier Jingle Resolution Order** (works even when a drive is re-mounted or a song comes from a friend's paired computer):
   1. **Exact `song_uid` binding** — Karamel's permanent `Song.song_uid` stays identical across portable exports, USB drives, and paired libraries.
   2. **Keyword & Metadata Rule Match** (for future / newly added / shared songs):
      - Case-insensitive rules matching normalized `title`, `artist`, `work` (anime/game/film), `language`, or `tags` (e.g., `artist matches "Yorushika"` → `UT-02`, `title matches /tokyo|shibuya|yamanote/i` → `UT-01`, `work matches /shinkansen|rail/i` → `UT-04`).
      - First matching rule by priority wins, so newly added or peer-shared songs immediately inherit an appropriate jingle before anyone composes a dedicated one.
   3. **Utasen Default `.ogg` Fallback** — pre-rendered line cue (zero silence, zero failure if no rule matches).

### Concern C: Pack Security Model (Installing / Launching a Companion App)
Karamel treats `.kpack` archives as untrusted sandboxes (`packs/sanitizer.py`, `packs/sandbox.py`): a `.kpack` **must never** silently drop or execute arbitrary OS binaries.

Two safe, transparent ways to deliver the "install prompt + launch from More & games" experience:
1. **First-party Karamel Desktop Optional Module (Cleanest UX):**
   - Karamel Desktop (Electron) ships or fetches a signed first-party optional **Utasen Jingle Studio** extension when the host checks *"Install Utasen Jingle Library & Studio"* while installing Utasen.
   - Clicking **Utasen Jingle Composer** in **More & games** opens it in a native desktop window (or dedicated host route) already connected to Karamel's local library API — no extra installer, no port juggling, no sandbox bypass.
2. **Signed Standalone Companion Executable + Host Launcher Hook:**
   - `utasen-jingle` is packaged as a signed standalone executable (`server/libraryServer.mjs` + `dist/`).
   - Karamel Desktop mediates installation consent and launches it on demand with a short-lived localhost API token (`--karamel-url` + `--dir <karamel-data>/jingles`), keeping third-party `.kpack` archives completely sandboxed.

---

## 4. Proposed Keyword & Rule Schema (Planned for v0.3)

Extending `JingleLibraryPack` (`src/core/schema.ts`) cleanly without breaking v1/v2 packs:

```ts
export interface JingleMatchRule {
  id: string;
  name: string;
  priority: number; // higher wins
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
```

Resolution at playback or preparation time in Karamel / Utasen (via the `JingleLookupProvider` chain in `src/core/schema.ts`):
```text
song_uid exact binding
  ──(miss)──► local normalized title/artist + JingleMatchRule
  ──(miss)──► [future, opt-in] central jingle library lookup (title + artist only)
  ──(miss)──► [future] on-device chorus-to-jingle generator
  ──(miss)──► Utasen default .ogg cue
```

### Future Opt-In Central / Community Jingle Library (Roadmapped Seam)
Not implemented today, but anticipated cleanly in `src/core/schema.ts` (`SongLookupKey` + `JingleLookupProvider`):
- **When it runs:** Only during explicit song preparation or on-demand host "Look up jingle" action — never as a background crawl, and strictly **opt-in / default-off** to align with Karamel's product boundaries.
- **Privacy boundary:** Sends **only** the song's title and artist (`SongLookupKey`), never library lists, singers, host identity, or audio files.
- **Lightweight symbolic payload:** Because each jingle is a 2–5 KB `JingleDocument` JSON (MIDI notes + 4-bank sound assignment + PA profile), a future central library needs no audio hosting — Karamel/Utasen caches the JSON locally and synthesizes/renders the `.ogg` locally on the user's computer.
- **Host authority:** Matches are proposals under Karamel's details rules — a jingle the host manually composed, edited, or refused is never overwritten.

---

## 5. Minimal Karamel Core Additions Required for Option 5

To make **Utasen Full** seamless while preserving Karamel's security boundaries:

| # | Small Karamel Core Seam | Why it's needed |
|---|---|---|
| 1 | **Per-song jingle audio lookup on `tv.up-next` / `tv.between`** | Lets Karamel's TV audio engine play a song's resolved pre-rendered `.ogg` jingle through the limiter with zero background processes. |
| 2 | **Expose `k.store` on `pad.feature` screens** (`contracts.py`, `sandbox.py`) | Lets the Utasen pad screen read/write jingle bindings & keyword rules directly under `storage:pack`. |
| 3 | **Host-only library & analysis read endpoint** (for companion/studio) | Lets the studio browse all reachable songs (local + USB + paired libraries) and read `song_analysis.json`, `melody.json`, `stem_facts.json`, and `stems_midi.json` for chorus-to-jingle generation. |
| 4 | **On-demand chorus-slice 6-stem extraction job** (for songs lacking 6-stems) | When a song has no 6-stem `stems_midi.json`, lets the studio ask Karamel's processor to run 6-stem separation + MIDI transcription **only on the selected 6–12 s chorus window** so Idea A harmonization can run quickly without re-separating the entire song (falling back to Idea B melody-only harmonization if unavailable). |
| 5 | **Optional Desktop launcher hook** (first-party / host-confirmed) | Lets **More & games → Utasen Jingle Composer** open the studio transparently on demand without breaking `.kpack` sandbox isolation. |
