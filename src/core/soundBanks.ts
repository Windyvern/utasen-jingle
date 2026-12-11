import type { TrainSoundType } from "./schema";

export interface TrainSoundBankSpec {
  id: TrainSoundType;
  code: string;
  lineBadge: string;
  name: string;
  nameJa: string;
  era: string;
  character: string;
  referenceHardware: string;
  color: string;
  gmProgram: number;
  /** Primary & optional shimmer layer loaded via smplr real samples */
  sampleLayers: Array<{
    kind: "soundfont" | "electric-piano" | "mallet";
    instrument: string;
    gain: number;
    octaveShift?: number;
    detuneCents?: number;
  }>;
  /** Suggested musical role */
  bestFor: string;
}

export const TRAIN_SOUND_BANKS: Record<TrainSoundType, TrainSoundBankSpec> = {
  "sh-fm": {
    id: "sh-fm",
    code: "SH-FM",
    lineBadge: "JY",
    name: "JR East Classic FM",
    nameJa: "JR東日本 FMチャイム",
    era: "1989–1996 · Yamanote / JR-SH",
    character:
      "Crystalline FM electric piano layered with glassy bell harmonics — crisp, buoyant, unmistakable JR-SH & Gokan Kobo sparkle.",
    referenceHardware: "Yamaha DX7 / TX81Z · FM Crystal",
    color: "#80C241",
    gmProgram: 4, // Electric Piano 2 (FM)
    sampleLayers: [
      { kind: "soundfont", instrument: "electric_piano_2", gain: 0.78 },
      { kind: "electric-piano", instrument: "TX81Z", gain: 0.34 },
      { kind: "soundfont", instrument: "fx_3_crystal", gain: 0.28 },
    ],
    bestFor: "Bright ascending melodies, arpeggios & Yamanote-style hooks",
  },
  "sc-mallet": {
    id: "sc-mallet",
    code: "SC-MALL",
    lineBadge: "JC",
    name: "Shinkansen & SC-88 Mallet",
    nameJa: "新幹線・東洋SCビブラフォン",
    era: "1993–Present · Shinkansen / Toyo Media / Teichiku",
    character:
      "Warm struck vibraphone blended with delicate celesta chime — classic Tokaido/Sanyo Shinkansen in-car chime & 90s Sound Canvas GS warmth.",
    referenceHardware: "Roland SC-88 / VCSL Vibraphone + Celesta",
    color: "#F15A22",
    gmProgram: 11, // Vibraphone
    sampleLayers: [
      { kind: "mallet", instrument: "Vibraphone - Hard Mallets", gain: 0.82 },
      { kind: "soundfont", instrument: "celesta", gain: 0.42 },
    ],
    bestFor: "Shinkansen chimes, lyrical melodies & warm evening cadences",
  },
  "ikst-ep": {
    id: "ikst-ep",
    code: "IKST-EP",
    lineBadge: "JK",
    name: "Modern Metro Ensemble",
    nameJa: "現代メトロ・IKST系",
    era: "2008–2026 · Switch / Tokyo Metro / JRE-IKST",
    character:
      "Clean electric grand keys paired with wooden marimba attack and airy glockenspiel sheen for crisp modern clarity.",
    referenceHardware: "Yamaha CP80 / XG Marimba + Glockenspiel",
    color: "#00A7E3",
    gmProgram: 12, // Marimba
    sampleLayers: [
      { kind: "electric-piano", instrument: "CP80", gain: 0.65 },
      { kind: "soundfont", instrument: "marimba", gain: 0.5 },
      { kind: "soundfont", instrument: "glockenspiel", gain: 0.25 },
    ],
    bestFor: "Syncopated pop hooks, upbeat anime choruses & clean accompaniment",
  },
  "chime-pa": {
    id: "chime-pa",
    code: "CHIME-PA",
    lineBadge: "JO",
    name: "Arrival & Platform Bell",
    nameJa: "接近・発車チューブラー",
    era: "Classic–Present · JR West / Osaka Loop / Keikyu",
    character:
      "Resonant metallic tubular bells with bright chime overtones — regal, high-visibility platform arrival & departure alert.",
    referenceHardware: "VCSL Tubular Bells + Music Box / Door Chime",
    color: "#E0464F",
    gmProgram: 14, // Tubular Bells
    sampleLayers: [
      { kind: "mallet", instrument: "Tubular Bells 1", gain: 0.78 },
      { kind: "soundfont", instrument: "music_box", gain: 0.44 },
    ],
    bestFor: "Bold 4-note arrival motifs, fanfare accents & platform alerts",
  },
};

export const TRAIN_SOUND_BANK_LIST: TrainSoundBankSpec[] = [
  TRAIN_SOUND_BANKS["sh-fm"],
  TRAIN_SOUND_BANKS["sc-mallet"],
  TRAIN_SOUND_BANKS["ikst-ep"],
  TRAIN_SOUND_BANKS["chime-pa"],
];
