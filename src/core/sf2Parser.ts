/**
 * Lightweight, dependency-free SoundFont2 (.sf2) parser for browser Web Audio & OfflineAudioContext.
 * Reads standard RIFF/sfbk chunks (`sdta/smpl` 16-bit PCM + `pdta` preset/instrument/sample headers)
 * so users can drop GeneralUser GS, FluidR3_GM, Roland SC-55/SC-88, DX7, or custom train chime .sf2 files.
 */

export interface SF2SampleHeader {
  name: string;
  start: number;
  end: number;
  startLoop: number;
  endLoop: number;
  sampleRate: number;
  originalPitch: number;
  pitchCorrection: number;
  sampleLink: number;
  sampleType: number;
}

export interface SF2Zone {
  keyLow: number;
  keyHigh: number;
  velLow: number;
  velHigh: number;
  sampleIndex: number;
  overridingRootKey: number;
  coarseTune: number;
  fineTune: number;
  loopMode: number; // 0 = none, 1 = continuous, 3 = loop until release
  attenuationDb: number;
  releaseSec: number;
}

export interface SF2Preset {
  key: string; // e.g. "000:011"
  name: string;
  bank: number;
  program: number;
  zones: SF2Zone[];
}

export interface ParsedSF2 {
  name: string;
  pcmData: Int16Array;
  samples: SF2SampleHeader[];
  presets: SF2Preset[];
}

const GEN_START_ADDR_OFFSET = 0;
const GEN_END_ADDR_OFFSET = 1;
const GEN_START_LOOP_OFFSET = 2;
const GEN_END_LOOP_OFFSET = 3;
const GEN_RELEASE_VOL_ENV = 38;
const GEN_INSTRUMENT = 41;
const GEN_KEY_RANGE = 43;
const GEN_VEL_RANGE = 44;
const GEN_ATTENUATION = 48;
const GEN_COARSE_TUNE = 51;
const GEN_FINE_TUNE = 52;
const GEN_SAMPLE_ID = 53;
const GEN_SAMPLE_MODES = 54;
const GEN_OVERRIDING_ROOT_KEY = 58;

function readAscii(view: DataView, offset: number, length: number): string {
  let out = "";
  for (let i = 0; i < length; i++) {
    const c = view.getUint8(offset + i);
    if (c === 0) break;
    out += String.fromCharCode(c);
  }
  return out.trim();
}

function timecentsToSeconds(tc: number): number {
  const clamped = Math.max(-12000, Math.min(8000, tc));
  return Math.pow(2, clamped / 1200);
}

interface BagEntry {
  genNdx: number;
  modNdx: number;
}

interface GenEntry {
  oper: number;
  amount: number; // signed 16-bit
  uAmount: number; // unsigned 16-bit
}

interface PresetHeader {
  name: string;
  program: number;
  bank: number;
  bagNdx: number;
}

interface InstHeader {
  name: string;
  bagNdx: number;
}

export function parseSF2(buffer: ArrayBuffer, fallbackName = "Custom SoundFont"): ParsedSF2 {
  const view = new DataView(buffer);
  if (buffer.byteLength < 12) {
    throw new Error("Invalid SF2 file: buffer too small.");
  }

  const riff = readAscii(view, 0, 4);
  const sfbk = readAscii(view, 8, 4);
  if (riff !== "RIFF" || sfbk !== "sfbk") {
    throw new Error("Invalid SF2 file: expected RIFF/sfbk header.");
  }

  let fontName = fallbackName;
  let smplOffset = -1;
  let smplSize = 0;

  const pdtaChunks = new Map<string, { offset: number; size: number }>();

  let pos = 12;
  const end = buffer.byteLength;

  while (pos + 8 <= end) {
    const chunkId = readAscii(view, pos, 4);
    const chunkSize = view.getUint32(pos + 4, true);
    const dataStart = pos + 8;
    const dataEnd = Math.min(end, dataStart + chunkSize);

    if (chunkId === "LIST" && dataStart + 4 <= dataEnd) {
      const listType = readAscii(view, dataStart, 4);
      let sub = dataStart + 4;
      while (sub + 8 <= dataEnd) {
        const subId = readAscii(view, sub, 4);
        const subSize = view.getUint32(sub + 4, true);
        const subData = sub + 8;
        if (listType === "INFO" && subId === "INAM") {
          const parsedName = readAscii(view, subData, Math.min(subSize, 256));
          if (parsedName) fontName = parsedName;
        } else if (listType === "sdta" && subId === "smpl") {
          smplOffset = subData;
          smplSize = subSize;
        } else if (listType === "pdta") {
          pdtaChunks.set(subId, { offset: subData, size: subSize });
        }
        sub = subData + subSize + (subSize % 2);
      }
    }

    pos = dataStart + chunkSize + (chunkSize % 2);
  }

  if (smplOffset < 0 || smplSize <= 0) {
    throw new Error("Invalid SF2 file: missing sdta/smpl sample data.");
  }

  const sampleCount = Math.floor(smplSize / 2);
  const pcmData = new Int16Array(sampleCount);
  for (let i = 0; i < sampleCount; i++) {
    pcmData[i] = view.getInt16(smplOffset + i * 2, true);
  }

  // Parse shdr (46 bytes each)
  const shdrChunk = pdtaChunks.get("shdr");
  const samples: SF2SampleHeader[] = [];
  if (shdrChunk) {
    const count = Math.floor(shdrChunk.size / 46);
    for (let i = 0; i < count; i++) {
      const o = shdrChunk.offset + i * 46;
      const name = readAscii(view, o, 20);
      if (name === "EOS") break;
      samples.push({
        name,
        start: view.getUint32(o + 20, true),
        end: view.getUint32(o + 24, true),
        startLoop: view.getUint32(o + 28, true),
        endLoop: view.getUint32(o + 32, true),
        sampleRate: view.getUint32(o + 36, true) || 44100,
        originalPitch: view.getUint8(o + 40),
        pitchCorrection: view.getInt8(o + 41),
        sampleLink: view.getUint16(o + 42, true),
        sampleType: view.getUint16(o + 44, true),
      });
    }
  }

  const parseBags = (chunkName: string): BagEntry[] => {
    const c = pdtaChunks.get(chunkName);
    if (!c) return [];
    const out: BagEntry[] = [];
    const count = Math.floor(c.size / 4);
    for (let i = 0; i < count; i++) {
      const o = c.offset + i * 4;
      out.push({
        genNdx: view.getUint16(o, true),
        modNdx: view.getUint16(o + 2, true),
      });
    }
    return out;
  };

  const parseGens = (chunkName: string): GenEntry[] => {
    const c = pdtaChunks.get(chunkName);
    if (!c) return [];
    const out: GenEntry[] = [];
    const count = Math.floor(c.size / 4);
    for (let i = 0; i < count; i++) {
      const o = c.offset + i * 4;
      out.push({
        oper: view.getUint16(o, true),
        amount: view.getInt16(o + 2, true),
        uAmount: view.getUint16(o + 2, true),
      });
    }
    return out;
  };

  const phdrChunk = pdtaChunks.get("phdr");
  const presetHeaders: PresetHeader[] = [];
  if (phdrChunk) {
    const count = Math.floor(phdrChunk.size / 38);
    for (let i = 0; i < count; i++) {
      const o = phdrChunk.offset + i * 38;
      presetHeaders.push({
        name: readAscii(view, o, 20),
        program: view.getUint16(o + 20, true),
        bank: view.getUint16(o + 22, true),
        bagNdx: view.getUint16(o + 24, true),
      });
    }
  }

  const instChunk = pdtaChunks.get("inst");
  const instHeaders: InstHeader[] = [];
  if (instChunk) {
    const count = Math.floor(instChunk.size / 22);
    for (let i = 0; i < count; i++) {
      const o = instChunk.offset + i * 22;
      instHeaders.push({
        name: readAscii(view, o, 20),
        bagNdx: view.getUint16(o + 20, true),
      });
    }
  }

  const pbags = parseBags("pbag");
  const pgens = parseGens("pgen");
  const ibags = parseBags("ibag");
  const igens = parseGens("igen");

  const getInstZones = (instIdx: number): SF2Zone[] => {
    if (instIdx < 0 || instIdx >= instHeaders.length - 1) return [];
    const bagStart = instHeaders[instIdx].bagNdx;
    const bagEnd = instHeaders[instIdx + 1].bagNdx;
    const zones: SF2Zone[] = [];

    let globalRoot = -1;
    let globalCoarse = 0;
    let globalFine = 0;
    let globalLoop = 0;
    let globalAtten = 0;
    let globalRelease = 0.45;

    for (let b = bagStart; b < bagEnd && b < ibags.length - 1; b++) {
      const gStart = ibags[b].genNdx;
      const gEnd = ibags[b + 1].genNdx;

      let keyLow = 0;
      let keyHigh = 127;
      let velLow = 0;
      let velHigh = 127;
      let sampleIndex = -1;
      let rootKey = globalRoot;
      let coarse = globalCoarse;
      let fine = globalFine;
      let loopMode = globalLoop;
      let atten = globalAtten;
      let release = globalRelease;
      let hasSample = false;

      for (let g = gStart; g < gEnd && g < igens.length; g++) {
        const gen = igens[g];
        switch (gen.oper) {
          case GEN_KEY_RANGE:
            keyLow = gen.uAmount & 0xff;
            keyHigh = (gen.uAmount >> 8) & 0xff;
            break;
          case GEN_VEL_RANGE:
            velLow = gen.uAmount & 0xff;
            velHigh = (gen.uAmount >> 8) & 0xff;
            break;
          case GEN_OVERRIDING_ROOT_KEY:
            rootKey = gen.amount;
            break;
          case GEN_COARSE_TUNE:
            coarse = gen.amount;
            break;
          case GEN_FINE_TUNE:
            fine = gen.amount;
            break;
          case GEN_SAMPLE_MODES:
            loopMode = gen.uAmount & 3;
            break;
          case GEN_ATTENUATION:
            atten = gen.amount / 10; // centibels -> dB
            break;
          case GEN_RELEASE_VOL_ENV:
            release = Math.min(4.0, Math.max(0.03, timecentsToSeconds(gen.amount)));
            break;
          case GEN_SAMPLE_ID:
            sampleIndex = gen.uAmount;
            hasSample = true;
            break;
          case GEN_START_ADDR_OFFSET:
          case GEN_END_ADDR_OFFSET:
          case GEN_START_LOOP_OFFSET:
          case GEN_END_LOOP_OFFSET:
            break;
        }
      }

      if (!hasSample && b === bagStart) {
        globalRoot = rootKey;
        globalCoarse = coarse;
        globalFine = fine;
        globalLoop = loopMode;
        globalAtten = atten;
        globalRelease = release;
      } else if (hasSample && sampleIndex >= 0 && sampleIndex < samples.length) {
        zones.push({
          keyLow,
          keyHigh,
          velLow,
          velHigh,
          sampleIndex,
          overridingRootKey: rootKey,
          coarseTune: coarse,
          fineTune: fine,
          loopMode,
          attenuationDb: atten,
          releaseSec: release,
        });
      }
    }
    return zones;
  };

  const presets: SF2Preset[] = [];
  for (let p = 0; p < presetHeaders.length - 1; p++) {
    const hdr = presetHeaders[p];
    if (hdr.name === "EOP") break;
    const bagStart = hdr.bagNdx;
    const bagEnd = presetHeaders[p + 1].bagNdx;
    const presetZones: SF2Zone[] = [];

    for (let b = bagStart; b < bagEnd && b < pbags.length - 1; b++) {
      const gStart = pbags[b].genNdx;
      const gEnd = pbags[b + 1].genNdx;

      let keyLow = 0;
      let keyHigh = 127;
      let coarseDelta = 0;
      let fineDelta = 0;
      let attenDelta = 0;
      let instIdx = -1;

      for (let g = gStart; g < gEnd && g < pgens.length; g++) {
        const gen = pgens[g];
        if (gen.oper === GEN_KEY_RANGE) {
          keyLow = gen.uAmount & 0xff;
          keyHigh = (gen.uAmount >> 8) & 0xff;
        } else if (gen.oper === GEN_COARSE_TUNE) {
          coarseDelta = gen.amount;
        } else if (gen.oper === GEN_FINE_TUNE) {
          fineDelta = gen.amount;
        } else if (gen.oper === GEN_ATTENUATION) {
          attenDelta = gen.amount / 10;
        } else if (gen.oper === GEN_INSTRUMENT) {
          instIdx = gen.uAmount;
        }
      }

      if (instIdx >= 0) {
        const izones = getInstZones(instIdx);
        for (const z of izones) {
          const mergedLow = Math.max(keyLow, z.keyLow);
          const mergedHigh = Math.min(keyHigh, z.keyHigh);
          if (mergedLow <= mergedHigh) {
            presetZones.push({
              ...z,
              keyLow: mergedLow,
              keyHigh: mergedHigh,
              coarseTune: z.coarseTune + coarseDelta,
              fineTune: z.fineTune + fineDelta,
              attenuationDb: z.attenuationDb + attenDelta,
            });
          }
        }
      }
    }

    if (presetZones.length > 0) {
      const bankStr = String(hdr.bank).padStart(3, "0");
      const progStr = String(hdr.program).padStart(3, "0");
      presets.push({
        key: `${bankStr}:${progStr}`,
        name: hdr.name || `Preset ${progStr}`,
        bank: hdr.bank,
        program: hdr.program,
        zones: presetZones,
      });
    }
  }

  presets.sort((a, b) => a.bank - b.bank || a.program - b.program);

  return {
    name: fontName,
    pcmData,
    samples,
    presets,
  };
}

export function extractSampleAudioBuffer(
  ctx: BaseAudioContext,
  sf2: ParsedSF2,
  sampleIndex: number
): AudioBuffer | null {
  const hdr = sf2.samples[sampleIndex];
  if (!hdr || hdr.end <= hdr.start || hdr.end > sf2.pcmData.length) {
    return null;
  }
  const len = hdr.end - hdr.start;
  const rate = Math.max(8000, Math.min(96000, hdr.sampleRate || 44100));
  const audioBuf = ctx.createBuffer(1, len, rate);
  const channel = audioBuf.getChannelData(0);
  for (let i = 0; i < len; i++) {
    channel[i] = sf2.pcmData[hdr.start + i] / 32768;
  }
  return audioBuf;
}
