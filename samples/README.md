# Custom SoundFonts (`.sf2`) & Chime Samples (`.wav`)

`utasen-jingle` ships with 4 built-in Japanese train sound banks (`SH-FM`, `SC-MALL`, `IKST-EP`, `CHIME-PA`) backed by real multi-sampled instruments (`smplr`) plus offline procedural FM/mallet/bell synths.

To use your own SoundFonts or recorded station chime samples, load them directly from the **Custom .SF2 / .WAV Samples** panel in the left sidebar (binary `.sf2` and `.wav` files are `.gitignore`d so large or third-party assets are not committed to the repo).

## Recommended Open / Free SoundFonts for Japanese Train Jingles

| SoundFont | License | Best for |
|---|---|---|
| **FluidR3_GM.sf2** ([`pianobooster/fluid-soundfont`](https://github.com/pianobooster/fluid-soundfont)) | MIT | Clean General MIDI Electric Piano 2 (prog 4), Celesta (prog 8), Music Box (prog 10), Vibraphone (prog 11), Marimba (prog 12), Tubular Bells (prog 14). |
| **GeneralUser GS** ([`mrbumpy409/GeneralUser-GS`](https://github.com/mrbumpy409/GeneralUser-GS)) | GeneralUser GS License v2.0 | Warm Roland GS-voiced bells, mallets, and synth pads ideal for 1990s station melodies. |
| **SC-55 SoundFont** ([`nitro-shoe/sc-55-soundfont`](https://github.com/nitro-shoe/sc-55-soundfont)) | Open community replica | Classic 1990s Roland Sound Canvas timbre used across private-railway and Toyo Media Links era arrangements. |
| **DX7 SF2 Banks** ([`Caskexe/DX`](https://github.com/Caskexe/DX)) | See repo | Authentic Yamaha DX7 FM bell and electric piano patches reminiscent of early JR East / Gokan Kobo chimes. |

## Single-Sample `.wav` Chimes

Drop any clean single-note `.wav`, `.mp3`, or `.ogg` sample (ideally tuned to **C4**). The studio automatically pitches it chromatically across the entire `C3–C6` piano roll and renders it through the selected Station PA acoustics bus.
