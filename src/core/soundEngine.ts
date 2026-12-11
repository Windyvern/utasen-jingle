import { ElectricPiano, Mallet, Soundfont } from "smplr";
import {
  jingleDurationSeconds,
  type JingleDocument,
  type JingleTrack,
  type PAProfile,
  type TrainSoundType,
} from "./schema";
import { TRAIN_SOUND_BANKS } from "./soundBanks";
import {
  extractSampleAudioBuffer,
  parseSF2,
  type ParsedSF2,
  type SF2Preset,
} from "./sf2Parser";

export type BankLoadState = "idle" | "loading" | "sampled" | "synth-only";

export interface CustomSampleAsset {
  id: string;
  name: string;
  rootMidi: number;
  buffer: AudioBuffer;
}

interface SmplrHandle {
  start: (opts: {
    note: number;
    velocity?: number;
    time?: number;
    duration?: number;
  }) => unknown;
  stop?: () => void;
}

interface LoadedBankLayer {
  handle: SmplrHandle;
  gain: number;
  octaveShift: number;
}

function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

/**
 * Builds a realistic procedural stereo Impulse Response for station reverb.
 */
function buildStationImpulse(
  ctx: BaseAudioContext,
  durationSec: number,
  decay: number,
  preDelaySec: number
): AudioBuffer {
  const rate = ctx.sampleRate;
  const length = Math.max(1, Math.floor(rate * durationSec));
  const preDelaySamples = Math.floor(rate * preDelaySec);
  const buffer = ctx.createBuffer(2, length, rate);

  // Deterministic pseudo-random generator for consistent offline renders
  let seed = 0x51a710a;
  const nextRand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return (seed / 0xffffffff) * 2 - 1;
  };

  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    let lp = 0;
    for (let i = preDelaySamples; i < length; i++) {
      const t = (i - preDelaySamples) / Math.max(1, length - preDelaySamples);
      const env = Math.pow(1 - t, decay);
      // Simple one-pole lowpass to tame metallic hiss on later reflections
      const white = nextRand();
      lp = lp * 0.55 + white * 0.45;
      // Add subtle early platform tile reflections
      const early =
        i - preDelaySamples === Math.floor(rate * (0.018 + ch * 0.004)) ||
        i - preDelaySamples === Math.floor(rate * (0.041 + ch * 0.006))
          ? 0.42
          : 0;
      data[i] = (lp * 0.65 + early) * env;
    }
  }
  return buffer;
}

interface MasterBus {
  input: GainNode;
  setProfile: (profile: PAProfile) => void;
}

function createMasterBus(ctx: BaseAudioContext, initialProfile: PAProfile): MasterBus {
  const input = ctx.createGain();
  input.gain.value = 0.85;

  const hp = ctx.createBiquadFilter();
  hp.type = "highpass";

  const presence = ctx.createBiquadFilter();
  presence.type = "peaking";

  const lp = ctx.createBiquadFilter();
  lp.type = "lowpass";

  const dryGain = ctx.createGain();
  const wetGain = ctx.createGain();
  const convolver = ctx.createConvolver();

  const compressor = ctx.createDynamicsCompressor();
  compressor.threshold.value = -10;
  compressor.knee.value = 12;
  compressor.ratio.value = 3.5;
  compressor.attack.value = 0.004;
  compressor.release.value = 0.14;

  const masterOut = ctx.createGain();
  masterOut.gain.value = 0.92;

  input.connect(hp);
  hp.connect(presence);
  presence.connect(lp);

  lp.connect(dryGain);
  lp.connect(convolver);
  convolver.connect(wetGain);

  dryGain.connect(compressor);
  wetGain.connect(compressor);
  compressor.connect(masterOut);
  masterOut.connect(ctx.destination);

  const irCache: Partial<Record<PAProfile, AudioBuffer>> = {};

  const setProfile = (profile: PAProfile) => {
    if (profile === "studio") {
      hp.frequency.value = 35;
      presence.frequency.value = 2600;
      presence.Q.value = 0.9;
      presence.gain.value = 1.0;
      lp.frequency.value = 18500;
      dryGain.gain.value = 0.95;
      wetGain.gain.value = 0.16;
      if (!irCache.studio) {
        irCache.studio = buildStationImpulse(ctx, 0.55, 2.8, 0.008);
      }
      convolver.buffer = irCache.studio;
    } else if (profile === "platform-pa") {
      // Authentic JR ceiling horn speaker EQ + tile platform reflection
      hp.frequency.value = 270;
      presence.frequency.value = 2900;
      presence.Q.value = 1.3;
      presence.gain.value = 5.2;
      lp.frequency.value = 6600;
      dryGain.gain.value = 0.78;
      wetGain.gain.value = 0.36;
      if (!irCache["platform-pa"]) {
        irCache["platform-pa"] = buildStationImpulse(ctx, 1.15, 2.3, 0.022);
      }
      convolver.buffer = irCache["platform-pa"];
    } else {
      // Wide underground concourse hall
      hp.frequency.value = 140;
      presence.frequency.value = 2200;
      presence.Q.value = 1.0;
      presence.gain.value = 2.6;
      lp.frequency.value = 9500;
      dryGain.gain.value = 0.7;
      wetGain.gain.value = 0.48;
      if (!irCache.concourse) {
        irCache.concourse = buildStationImpulse(ctx, 2.1, 2.0, 0.032);
      }
      convolver.buffer = irCache.concourse;
    }
  };

  setProfile(initialProfile);

  return { input, setProfile };
}

/**
 * High-craft procedural Web Audio voices modeling the 4 iconic Japanese train jingle sound families.
 * Used as zero-latency fallback when offline, when "Pure Synth" is chosen, and for OfflineAudioContext WAV export.
 */
export function triggerProceduralTrainVoice(
  ctx: BaseAudioContext,
  destination: AudioNode,
  soundType: TrainSoundType,
  midi: number,
  startTime: number,
  durationSec: number,
  velocity: number,
  trackVolume = 1
): void {
  const freq = midiToFreq(midi);
  const vel = Math.max(0.05, Math.min(1, velocity)) * Math.max(0, Math.min(1.5, trackVolume));
  const dur = Math.max(0.06, durationSec);

  const voiceGain = ctx.createGain();
  voiceGain.connect(destination);

  if (soundType === "sh-fm") {
    // Yamaha DX7 / TX81Z JR-SH classic FM electric piano + crystalline bell shimmer
    const carrier = ctx.createOscillator();
    carrier.type = "sine";
    carrier.frequency.setValueAtTime(freq, startTime);

    const modBody = ctx.createOscillator();
    modBody.type = "sine";
    modBody.frequency.setValueAtTime(freq * 1.0, startTime);
    const modBodyGain = ctx.createGain();
    modBodyGain.gain.setValueAtTime(freq * 1.65 * vel, startTime);
    modBodyGain.gain.exponentialRampToValueAtTime(Math.max(1, freq * 0.14), startTime + Math.min(0.45, dur + 0.12));

    // Characteristic DX7 14:1 tine transient
    const modTine = ctx.createOscillator();
    modTine.type = "sine";
    modTine.frequency.setValueAtTime(freq * 14, startTime);
    const modTineGain = ctx.createGain();
    modTineGain.gain.setValueAtTime(freq * 0.9 * vel, startTime);
    modTineGain.gain.exponentialRampToValueAtTime(0.01, startTime + 0.075);

    // Subtle glassy FM bell shimmer (+1 octave + 3.5x partial)
    const bellOsc = ctx.createOscillator();
    bellOsc.type = "sine";
    bellOsc.frequency.setValueAtTime(freq * 2.0, startTime);
    const bellGain = ctx.createGain();
    bellGain.gain.setValueAtTime(0.2 * vel, startTime);
    bellGain.gain.exponentialRampToValueAtTime(0.0008, startTime + dur + 0.55);

    modBody.connect(modBodyGain);
    modTine.connect(modTineGain);
    modBodyGain.connect(carrier.frequency);
    modTineGain.connect(carrier.frequency);

    const release = 0.42;
    const stopAt = startTime + dur + release;
    voiceGain.gain.setValueAtTime(0.0001, startTime);
    voiceGain.gain.linearRampToValueAtTime(0.42 * vel, startTime + 0.006);
    voiceGain.gain.exponentialRampToValueAtTime(0.24 * vel, startTime + Math.min(0.22, dur));
    voiceGain.gain.setValueAtTime(0.22 * vel, startTime + dur);
    voiceGain.gain.exponentialRampToValueAtTime(0.0001, stopAt);

    carrier.connect(voiceGain);
    bellOsc.connect(bellGain);
    bellGain.connect(destination);

    carrier.start(startTime);
    modBody.start(startTime);
    modTine.start(startTime);
    bellOsc.start(startTime);

    carrier.stop(stopAt + 0.02);
    modBody.stop(stopAt + 0.02);
    modTine.stop(startTime + 0.12);
    bellOsc.stop(stopAt + 0.18);
  } else if (soundType === "sc-mallet") {
    // Roland SC-88 / Toyo Media Links Vibraphone + Celesta
    const fund = ctx.createOscillator();
    fund.type = "sine";
    fund.frequency.setValueAtTime(freq, startTime);

    // Vibraphone 4:1 bar harmonic
    const over1 = ctx.createOscillator();
    over1.type = "sine";
    over1.frequency.setValueAtTime(freq * 4.0, startTime);
    const over1Gain = ctx.createGain();
    over1Gain.gain.setValueAtTime(0.18 * vel, startTime);
    over1Gain.gain.exponentialRampToValueAtTime(0.0005, startTime + 0.24);

    // Celesta airy octave chime
    const celesta = ctx.createOscillator();
    celesta.type = "triangle";
    celesta.frequency.setValueAtTime(freq * 2.0, startTime);
    const celestaGain = ctx.createGain();
    celestaGain.gain.setValueAtTime(0.11 * vel, startTime);
    celestaGain.gain.exponentialRampToValueAtTime(0.0005, startTime + dur + 0.35);

    // Gentle motor tremolo (5.2 Hz)
    const trem = ctx.createOscillator();
    trem.type = "sine";
    trem.frequency.setValueAtTime(5.2, startTime);
    const tremDepth = ctx.createGain();
    tremDepth.gain.value = 0.055 * vel;
    trem.connect(tremDepth);
    tremDepth.connect(voiceGain.gain);

    const release = 0.65;
    const stopAt = startTime + dur + release;
    voiceGain.gain.setValueAtTime(0.0001, startTime);
    voiceGain.gain.linearRampToValueAtTime(0.45 * vel, startTime + 0.009);
    voiceGain.gain.exponentialRampToValueAtTime(0.22 * vel, startTime + dur);
    voiceGain.gain.exponentialRampToValueAtTime(0.0001, stopAt);

    fund.connect(voiceGain);
    over1.connect(over1Gain);
    over1Gain.connect(destination);
    celesta.connect(celestaGain);
    celestaGain.connect(destination);

    fund.start(startTime);
    over1.start(startTime);
    celesta.start(startTime);
    trem.start(startTime);

    fund.stop(stopAt + 0.02);
    over1.stop(startTime + 0.28);
    celesta.stop(stopAt + 0.02);
    trem.stop(stopAt + 0.02);
  } else if (soundType === "ikst-ep") {
    // Modern Switch / JRE-IKST / Tokyo Metro clean electric grand + marimba wood attack + glock ping
    const osc1 = ctx.createOscillator();
    osc1.type = "triangle";
    osc1.frequency.setValueAtTime(freq, startTime);

    const osc2 = ctx.createOscillator();
    osc2.type = "sine";
    osc2.frequency.setValueAtTime(freq * 2, startTime);
    osc2.detune.setValueAtTime(3.5, startTime);

    // Marimba woody 3.98x transient
    const wood = ctx.createOscillator();
    wood.type = "sine";
    wood.frequency.setValueAtTime(freq * 3.98, startTime);
    const woodGain = ctx.createGain();
    woodGain.gain.setValueAtTime(0.22 * vel, startTime);
    woodGain.gain.exponentialRampToValueAtTime(0.0005, startTime + 0.065);

    // Subtle bright glockenspiel top sparkle (+2 octaves)
    const glock = ctx.createOscillator();
    glock.type = "sine";
    glock.frequency.setValueAtTime(Math.min(12000, freq * 4), startTime);
    const glockGain = ctx.createGain();
    glockGain.gain.setValueAtTime(0.075 * vel, startTime);
    glockGain.gain.exponentialRampToValueAtTime(0.0004, startTime + 0.32);

    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.setValueAtTime(Math.min(9500, freq * 7), startTime);
    lp.frequency.exponentialRampToValueAtTime(Math.max(900, freq * 2.2), startTime + dur + 0.25);

    const osc2Gain = ctx.createGain();
    osc2Gain.gain.value = 0.28;

    osc1.connect(lp);
    osc2.connect(osc2Gain);
    osc2Gain.connect(lp);
    lp.connect(voiceGain);

    wood.connect(woodGain);
    woodGain.connect(destination);
    glock.connect(glockGain);
    glockGain.connect(destination);

    const release = 0.34;
    const stopAt = startTime + dur + release;
    voiceGain.gain.setValueAtTime(0.0001, startTime);
    voiceGain.gain.linearRampToValueAtTime(0.44 * vel, startTime + 0.005);
    voiceGain.gain.exponentialRampToValueAtTime(0.18 * vel, startTime + dur);
    voiceGain.gain.exponentialRampToValueAtTime(0.0001, stopAt);

    osc1.start(startTime);
    osc2.start(startTime);
    wood.start(startTime);
    glock.start(startTime);

    osc1.stop(stopAt + 0.02);
    osc2.stop(stopAt + 0.02);
    wood.stop(startTime + 0.09);
    glock.stop(startTime + 0.36);
  } else {
    // CHIME-PA: Shinkansen / JR West / Arrival Tubular Bell chime
    const partials: Array<[number, number, number]> = [
      [1.0, 0.38, dur + 1.15],
      [2.0, 0.22, dur + 0.85],
      [2.756, 0.14, dur + 0.52],
      [4.07, 0.09, 0.32],
      [5.404, 0.055, 0.16],
    ];

    for (const [ratio, amp, decaySec] of partials) {
      const pFreq = freq * ratio;
      if (pFreq > 15500) continue;
      const osc = ctx.createOscillator();
      osc.type = "sine";
      osc.frequency.setValueAtTime(pFreq, startTime);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, startTime);
      g.gain.linearRampToValueAtTime(amp * vel, startTime + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, startTime + decaySec);

      osc.connect(g);
      g.connect(destination);
      osc.start(startTime);
      osc.stop(startTime + decaySec + 0.03);
    }
  }
}

function triggerSF2Note(
  ctx: BaseAudioContext,
  destination: AudioNode,
  sf2: ParsedSF2,
  preset: SF2Preset,
  midi: number,
  startTime: number,
  durationSec: number,
  velocity: number,
  trackVolume: number,
  bufferCache: Map<number, AudioBuffer>
): boolean {
  const vel127 = Math.round(Math.max(1, Math.min(127, velocity * 127)));
  const matchingZones = preset.zones.filter(
    (z) =>
      midi >= z.keyLow &&
      midi <= z.keyHigh &&
      vel127 >= z.velLow &&
      vel127 <= z.velHigh
  );

  const zonesToUse =
    matchingZones.length > 0 ? matchingZones.slice(0, 2) : preset.zones.slice(0, 1);
  if (zonesToUse.length === 0) return false;

  let played = false;
  for (const zone of zonesToUse) {
    const hdr = sf2.samples[zone.sampleIndex];
    if (!hdr) continue;
    let buf = bufferCache.get(zone.sampleIndex);
    if (!buf) {
      const extracted = extractSampleAudioBuffer(ctx, sf2, zone.sampleIndex);
      if (!extracted) continue;
      buf = extracted;
      bufferCache.set(zone.sampleIndex, buf);
    }

    const src = ctx.createBufferSource();
    src.buffer = buf;

    const rootKey =
      zone.overridingRootKey >= 0 && zone.overridingRootKey <= 127
        ? zone.overridingRootKey
        : hdr.originalPitch <= 127
          ? hdr.originalPitch
          : 60;

    const semitones =
      midi - rootKey + zone.coarseTune + (zone.fineTune + hdr.pitchCorrection) / 100;
    src.playbackRate.setValueAtTime(Math.pow(2, semitones / 12), startTime);

    if (
      (zone.loopMode === 1 || zone.loopMode === 3) &&
      hdr.endLoop > hdr.startLoop &&
      hdr.startLoop >= hdr.start &&
      hdr.endLoop <= hdr.end
    ) {
      src.loop = true;
      src.loopStart = (hdr.startLoop - hdr.start) / hdr.sampleRate;
      src.loopEnd = (hdr.endLoop - hdr.start) / hdr.sampleRate;
    }

    const attenLinear = Math.pow(10, -Math.max(0, zone.attenuationDb) / 20);
    const amp = Math.min(1.2, velocity * trackVolume * attenLinear * 0.72);
    const release = Math.max(0.08, Math.min(1.8, zone.releaseSec));
    const stopAt = startTime + Math.max(0.06, durationSec) + release;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, startTime);
    env.gain.linearRampToValueAtTime(amp, startTime + 0.005);
    env.gain.setValueAtTime(amp, startTime + Math.max(0.06, durationSec));
    env.gain.exponentialRampToValueAtTime(0.0001, stopAt);

    src.connect(env);
    env.connect(destination);
    src.start(startTime);
    src.stop(stopAt + 0.02);
    played = true;
  }
  return played;
}

function triggerCustomSampleNote(
  ctx: BaseAudioContext,
  destination: AudioNode,
  sample: CustomSampleAsset,
  midi: number,
  startTime: number,
  durationSec: number,
  velocity: number,
  trackVolume: number
): void {
  const src = ctx.createBufferSource();
  src.buffer = sample.buffer;
  const semitones = midi - sample.rootMidi;
  src.playbackRate.setValueAtTime(Math.pow(2, semitones / 12), startTime);

  const env = ctx.createGain();
  const amp = Math.max(0.04, Math.min(1.2, velocity * trackVolume * 0.8));
  const dur = Math.max(0.08, durationSec);
  const release = 0.35;
  const stopAt = startTime + dur + release;

  env.gain.setValueAtTime(0.0001, startTime);
  env.gain.linearRampToValueAtTime(amp, startTime + 0.005);
  env.gain.setValueAtTime(amp, startTime + dur);
  env.gain.exponentialRampToValueAtTime(0.0001, stopAt);

  src.connect(env);
  env.connect(destination);
  src.start(startTime);
  src.stop(stopAt + 0.03);
}

export class TrainSoundEngine {
  private ctx: AudioContext | null = null;
  private master: MasterBus | null = null;
  private paProfile: PAProfile = "platform-pa";
  private useRealSamples = true;

  private bankStates: Record<TrainSoundType, BankLoadState> = {
    "sh-fm": "idle",
    "sc-mallet": "idle",
    "ikst-ep": "idle",
    "chime-pa": "idle",
  };
  private loadedBanks = new Map<TrainSoundType, LoadedBankLayer[]>();
  private loadingPromises = new Map<TrainSoundType, Promise<void>>();

  private loadedSF2: ParsedSF2 | null = null;
  private sf2BufferCache = new Map<number, AudioBuffer>();
  private customSamples = new Map<string, CustomSampleAsset>();

  private listeners = new Set<() => void>();

  public subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emitChange(): void {
    for (const l of this.listeners) l();
  }

  public ensureContext(): AudioContext {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();
      this.master = createMasterBus(this.ctx, this.paProfile);
    }
    if (this.ctx.state === "suspended") {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  public getCurrentTime(): number {
    return this.ensureContext().currentTime;
  }

  public getBankStates(): Record<TrainSoundType, BankLoadState> {
    return { ...this.bankStates };
  }

  public getUseRealSamples(): boolean {
    return this.useRealSamples;
  }

  public setUseRealSamples(enabled: boolean): void {
    this.useRealSamples = enabled;
    this.emitChange();
  }

  public setPAProfile(profile: PAProfile): void {
    this.paProfile = profile;
    if (this.master) {
      this.master.setProfile(profile);
    }
    this.emitChange();
  }

  public getPAProfile(): PAProfile {
    return this.paProfile;
  }

  public getLoadedSF2(): ParsedSF2 | null {
    return this.loadedSF2;
  }

  public getCustomSamples(): CustomSampleAsset[] {
    return Array.from(this.customSamples.values());
  }

  public async preloadAllBanks(): Promise<void> {
    await Promise.allSettled(
      (["sh-fm", "sc-mallet", "ikst-ep", "chime-pa"] as TrainSoundType[]).map((b) =>
        this.loadBank(b)
      )
    );
  }

  public async loadBank(soundType: TrainSoundType): Promise<void> {
    if (this.bankStates[soundType] === "sampled") return;
    const existing = this.loadingPromises.get(soundType);
    if (existing) return existing;

    const ctx = this.ensureContext();
    const masterInput = this.master!.input;
    const spec = TRAIN_SOUND_BANKS[soundType];

    this.bankStates[soundType] = "loading";
    this.emitChange();

    const task = (async () => {
      try {
        const layers: LoadedBankLayer[] = [];
        for (const layerSpec of spec.sampleLayers) {
          const layerGain = ctx.createGain();
          layerGain.gain.value = layerSpec.gain;
          layerGain.connect(masterInput);

          let inst: { load: Promise<unknown>; start: SmplrHandle["start"]; stop?: () => void };
          if (layerSpec.kind === "electric-piano") {
            inst = new ElectricPiano(ctx, {
              instrument: layerSpec.instrument,
              destination: layerGain,
            });
          } else if (layerSpec.kind === "mallet") {
            inst = new Mallet(ctx, {
              instrument: layerSpec.instrument,
              destination: layerGain,
            });
          } else {
            inst = new Soundfont(ctx, {
              instrument: layerSpec.instrument,
              destination: layerGain,
            });
          }

          // Timeout guard so offline environments fall back smoothly
          await Promise.race([
            inst.load,
            new Promise((_, reject) =>
              setTimeout(() => reject(new Error("Sample load timeout")), 10000)
            ),
          ]);

          layers.push({
            handle: inst,
            gain: layerSpec.gain,
            octaveShift: layerSpec.octaveShift ?? 0,
          });
        }

        this.loadedBanks.set(soundType, layers);
        this.bankStates[soundType] = "sampled";
      } catch {
        this.bankStates[soundType] = "synth-only";
      } finally {
        this.loadingPromises.delete(soundType);
        this.emitChange();
      }
    })();

    this.loadingPromises.set(soundType, task);
    return task;
  }

  public async loadSoundFontFile(file: File): Promise<ParsedSF2> {
    const buffer = await file.arrayBuffer();
    return this.loadSoundFontBuffer(buffer, file.name.replace(/\.sf2$/i, ""));
  }

  public loadSoundFontBuffer(buffer: ArrayBuffer, name = "Custom SoundFont"): ParsedSF2 {
    const parsed = parseSF2(buffer, name);
    this.loadedSF2 = parsed;
    this.sf2BufferCache.clear();
    this.emitChange();
    return parsed;
  }

  public async loadCustomSampleFile(
    file: File,
    rootMidi = 60
  ): Promise<CustomSampleAsset> {
    const arr = await file.arrayBuffer();
    const id = `sample-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    return this.loadCustomSampleBuffer(
      arr,
      file.name.replace(/\.(wav|mp3|ogg|flac|m4a)$/i, ""),
      rootMidi,
      id
    );
  }

  public async loadCustomSampleBuffer(
    buffer: ArrayBuffer,
    name: string,
    rootMidi = 60,
    id?: string
  ): Promise<CustomSampleAsset> {
    const ctx = this.ensureContext();
    // decodeAudioData detaches the passed buffer, so slice a copy first
    const decoded = await ctx.decodeAudioData(buffer.slice(0));
    const assetId =
      id ?? `sample-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const asset: CustomSampleAsset = {
      id: assetId,
      name,
      rootMidi,
      buffer: decoded,
    };
    this.customSamples.set(assetId, asset);
    this.emitChange();
    return asset;
  }

  public playNote(params: {
    track: JingleTrack;
    midi: number;
    startTime?: number;
    durationSec: number;
    velocity: number;
  }): void {
    const ctx = this.ensureContext();
    const masterInput = this.master!.input;
    const when = params.startTime ?? ctx.currentTime + 0.005;
    const { track, midi, durationSec, velocity } = params;

    // 1. Custom SF2 preset mode
    if (track.sourceMode === "sf2" && this.loadedSF2 && track.sf2PresetKey) {
      const preset = this.loadedSF2.presets.find((p) => p.key === track.sf2PresetKey);
      if (preset) {
        const ok = triggerSF2Note(
          ctx,
          masterInput,
          this.loadedSF2,
          preset,
          midi,
          when,
          durationSec,
          velocity,
          track.volume,
          this.sf2BufferCache
        );
        if (ok) return;
      }
    }

    // 2. Custom dropped WAV/MP3 sample mode
    if (track.sourceMode === "sample" && track.customSampleId) {
      const sample = this.customSamples.get(track.customSampleId);
      if (sample) {
        triggerCustomSampleNote(
          ctx,
          masterInput,
          sample,
          midi,
          when,
          durationSec,
          velocity,
          track.volume
        );
        return;
      }
    }

    // 3. Built-in 4 train sound banks (real smplr samples when loaded + enabled)
    if (this.useRealSamples) {
      const layers = this.loadedBanks.get(track.soundType);
      if (layers && layers.length > 0) {
        const vel127 = Math.max(
          12,
          Math.min(127, Math.round(velocity * track.volume * 112))
        );
        for (const layer of layers) {
          const noteNum = Math.max(21, Math.min(108, midi + layer.octaveShift * 12));
          layer.handle.start({
            note: noteNum,
            velocity: vel127,
            time: when,
            duration: Math.max(0.08, durationSec),
          });
        }
        return;
      } else if (this.bankStates[track.soundType] === "idle") {
        // Trigger background sample fetch while playing zero-latency procedural voice right away
        void this.loadBank(track.soundType);
      }
    }

    // 4. Zero-latency procedural train synth voice
    triggerProceduralTrainVoice(
      ctx,
      masterInput,
      track.soundType,
      midi,
      when,
      durationSec,
      velocity,
      track.volume
    );
  }

  public previewBank(soundType: TrainSoundType): void {
    const dummyTrack: JingleTrack = {
      id: "preview",
      name: "Preview",
      role: "lead",
      soundType,
      sourceMode: "bank",
      volume: 0.9,
      muted: false,
      solo: false,
      color: TRAIN_SOUND_BANKS[soundType].color,
      gmProgram: TRAIN_SOUND_BANKS[soundType].gmProgram,
    };
    const now = this.getCurrentTime() + 0.02;
    const motif = [64, 67, 71, 76]; // E4-G4-B4-E5 transit chime chord arpeggio
    motif.forEach((midi, idx) => {
      this.playNote({
        track: dummyTrack,
        midi,
        startTime: now + idx * 0.14,
        durationSec: idx === motif.length - 1 ? 0.65 : 0.28,
        velocity: idx === motif.length - 1 ? 0.92 : 0.78,
      });
    });
  }

  /**
   * Renders the full jingle offline into a 16-bit 44.1 kHz stereo WAV Blob
   * (preserving station PA speaker EQ, reverb, SF2/WAV custom samples, and all 4 train voices).
   */
  public async renderJingleToWav(doc: JingleDocument): Promise<Blob> {
    const sampleRate = 44100;
    const secPerBeat = 60 / Math.max(30, doc.bpm);
    const totalSec = jingleDurationSeconds(doc) + 2.2; // include reverb tail
    const totalFrames = Math.ceil(totalSec * sampleRate);

    const offline = new OfflineAudioContext(2, totalFrames, sampleRate);
    const master = createMasterBus(offline, doc.paProfile);
    const offlineSf2Cache = new Map<number, AudioBuffer>();

    const anySolo = doc.tracks.some((t) => t.solo);
    const trackMap = new Map(doc.tracks.map((t) => [t.id, t]));

    for (const note of doc.notes) {
      const track = trackMap.get(note.trackId);
      if (!track || track.muted) continue;
      if (anySolo && !track.solo) continue;

      const startTime = 0.04 + note.startBeat * secPerBeat;
      const durationSec = Math.max(0.06, note.durationBeats * secPerBeat);

      let handled = false;
      if (track.sourceMode === "sf2" && this.loadedSF2 && track.sf2PresetKey) {
        const preset = this.loadedSF2.presets.find((p) => p.key === track.sf2PresetKey);
        if (preset) {
          handled = triggerSF2Note(
            offline,
            master.input,
            this.loadedSF2,
            preset,
            note.midi,
            startTime,
            durationSec,
            note.velocity,
            track.volume,
            offlineSf2Cache
          );
        }
      } else if (track.sourceMode === "sample" && track.customSampleId) {
        const sample = this.customSamples.get(track.customSampleId);
        if (sample) {
          triggerCustomSampleNote(
            offline,
            master.input,
            sample,
            note.midi,
            startTime,
            durationSec,
            note.velocity,
            track.volume
          );
          handled = true;
        }
      }

      if (!handled) {
        triggerProceduralTrainVoice(
          offline,
          master.input,
          track.soundType,
          note.midi,
          startTime,
          durationSec,
          note.velocity,
          track.volume
        );
      }
    }

    const rendered = await offline.startRendering();
    return audioBufferToWavBlob(rendered);
  }
}

export function audioBufferToWavBlob(buffer: AudioBuffer): Blob {
  const numChannels = buffer.numberOfChannels;
  const sampleRate = buffer.sampleRate;
  const numFrames = buffer.length;
  const bytesPerSample = 2;
  const blockAlign = numChannels * bytesPerSample;
  const dataSize = numFrames * blockAlign;
  const out = new ArrayBuffer(44 + dataSize);
  const view = new DataView(out);

  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i));
  };

  writeStr(0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true);
  writeStr(36, "data");
  view.setUint32(40, dataSize, true);

  const channels: Float32Array[] = [];
  for (let c = 0; c < numChannels; c++) {
    channels.push(buffer.getChannelData(c));
  }

  let offset = 44;
  for (let i = 0; i < numFrames; i++) {
    for (let c = 0; c < numChannels; c++) {
      const s = Math.max(-1, Math.min(1, channels[c][i]));
      view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
      offset += 2;
    }
  }

  return new Blob([out], { type: "audio/wav" });
}
