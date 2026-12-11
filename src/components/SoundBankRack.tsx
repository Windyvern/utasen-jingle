import React, { useRef } from "react";
import { FileAudio, Radio, Sparkles, Upload, Volume2 } from "lucide-react";
import type {
  JingleTrack,
  PAProfile,
  TrainSoundType,
} from "../core/schema";
import { TRAIN_SOUND_BANK_LIST } from "../core/soundBanks";
import type { BankLoadState, CustomSampleAsset } from "../core/soundEngine";
import type { ParsedSF2 } from "../core/sf2Parser";

interface SoundBankRackProps {
  activeTrack: JingleTrack;
  tracks: JingleTrack[];
  bankStates: Record<TrainSoundType, BankLoadState>;
  useRealSamples: boolean;
  paProfile: PAProfile;
  loadedSF2: ParsedSF2 | null;
  customSamples: CustomSampleAsset[];
  onSelectTrack: (trackId: string) => void;
  onUpdateTrack: (trackId: string, patch: Partial<JingleTrack>) => void;
  onPreviewBank: (soundType: TrainSoundType) => void;
  onToggleRealSamples: (enabled: boolean) => void;
  onPreloadSamples: () => void;
  onChangePAProfile: (profile: PAProfile) => void;
  onLoadSF2File: (file: File) => void;
  onLoadCustomSampleFile: (file: File) => void;
}

export const SoundBankRack: React.FC<SoundBankRackProps> = ({
  activeTrack,
  tracks,
  bankStates,
  useRealSamples,
  paProfile,
  loadedSF2,
  customSamples,
  onSelectTrack,
  onUpdateTrack,
  onPreviewBank,
  onToggleRealSamples,
  onPreloadSamples,
  onChangePAProfile,
  onLoadSF2File,
  onLoadCustomSampleFile,
}) => {
  const sf2InputRef = useRef<HTMLInputElement | null>(null);
  const sampleInputRef = useRef<HTMLInputElement | null>(null);

  return (
    <aside className="side-column">
      {/* 1. Multi-Track Mixer */}
      <div className="panel-section">
        <div className="panel-header">
          <span className="panel-title">Tracks · トラック構成 (4ch)</span>
        </div>
        <div className="track-list">
          {tracks.map((track) => {
            const isActive = track.id === activeTrack.id;
            return (
              <div
                key={track.id}
                className={`track-row ${isActive ? "active" : ""}`}
                style={{ ["--track-color" as string]: track.color }}
                onClick={() => onSelectTrack(track.id)}
              >
                <div className="track-row-top">
                  <span className="track-dot" />
                  <span className="track-name">{track.name}</span>
                  <span className="status-chip">
                    {track.sourceMode === "sf2"
                      ? "SF2"
                      : track.sourceMode === "sample"
                        ? "WAV"
                        : track.soundType.toUpperCase()}
                  </span>
                  <button
                    type="button"
                    className={`track-mini-btn ${track.muted ? "muted" : ""}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      onUpdateTrack(track.id, { muted: !track.muted });
                    }}
                    title="Mute track"
                  >
                    M
                  </button>
                  <button
                    type="button"
                    className={`track-mini-btn ${track.solo ? "solo" : ""}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      onUpdateTrack(track.id, { solo: !track.solo });
                    }}
                    title="Solo track"
                  >
                    S
                  </button>
                </div>
                <div className="track-row-bottom">
                  <Volume2 size={12} color="#76808f" />
                  <input
                    type="range"
                    min={0}
                    max={1.2}
                    step={0.02}
                    value={track.volume}
                    className="vol-slider"
                    onClick={(e) => e.stopPropagation()}
                    onChange={(e) =>
                      onUpdateTrack(track.id, { volume: parseFloat(e.target.value) })
                    }
                  />
                  <span className="mono" style={{ fontSize: 10.5, color: "#a7b0bc", width: 32 }}>
                    {Math.round(track.volume * 100)}%
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* 2. The 4 Train Jingle Sound Types */}
      <div className="panel-section">
        <div className="panel-header">
          <span className="panel-title">
            <Sparkles size={13} color="#FFD400" />4 Train Sounds · 駅メロ音源
          </span>
          <button
            type="button"
            className="btn"
            style={{ padding: "3px 7px", fontSize: 11 }}
            onClick={onPreloadSamples}
            title="Fetch real multi-sampled instruments (TX81Z, VCSL Vibraphone/Tubular Bells, FluidR3)"
          >
            Load Samples
          </button>
        </div>

        <div className="sound-bank-grid">
          {TRAIN_SOUND_BANK_LIST.map((bank) => {
            const isSelected =
              activeTrack.sourceMode === "bank" && activeTrack.soundType === bank.id;
            const loadState = bankStates[bank.id];
            const stateLabel = !useRealSamples
              ? "FM SYNTH"
              : loadState === "sampled"
                ? "REAL SAMPLES"
                : loadState === "loading"
                  ? "LOADING…"
                  : loadState === "synth-only"
                    ? "OFFLINE SYNTH"
                    : "READY (CLICK)";
            const chipClass =
              useRealSamples && loadState === "sampled"
                ? "sampled"
                : loadState === "loading"
                  ? "loading"
                  : "synth";

            return (
              <div
                key={bank.id}
                role="button"
                tabIndex={0}
                className={`sound-bank-card ${isSelected ? "selected" : ""}`}
                style={{ ["--bank-color" as string]: bank.color }}
                onClick={() =>
                  onUpdateTrack(activeTrack.id, {
                    sourceMode: "bank",
                    soundType: bank.id,
                    color: bank.color,
                    gmProgram: bank.gmProgram,
                  })
                }
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    onUpdateTrack(activeTrack.id, {
                      sourceMode: "bank",
                      soundType: bank.id,
                      color: bank.color,
                      gmProgram: bank.gmProgram,
                    });
                  }
                }}
              >
                <div className="bank-top-row">
                  <span className="line-roundel">{bank.lineBadge}</span>
                  <div className="bank-name-col">
                    <span className="bank-name">{bank.name}</span>
                    <span className="bank-name-ja jp">{bank.nameJa}</span>
                  </div>
                  <button
                    type="button"
                    className="btn btn-icon"
                    onClick={(e) => {
                      e.stopPropagation();
                      onPreviewBank(bank.id);
                    }}
                    title={`Audition ${bank.name} chime`}
                  >
                    ♪
                  </button>
                </div>
                <div className="bank-desc">{bank.character}</div>
                <div className="bank-meta-row">
                  <span style={{ fontSize: 10, color: "#8f99a8" }}>
                    {bank.referenceHardware}
                  </span>
                  <span className={`status-chip ${chipClass}`}>{stateLabel}</span>
                </div>
              </div>
            );
          })}
        </div>

        <label
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
            marginTop: 10,
            fontSize: 12,
            color: "#b8c1cd",
            cursor: "pointer",
          }}
        >
          <input
            type="checkbox"
            checked={useRealSamples}
            onChange={(e) => onToggleRealSamples(e.target.checked)}
          />
          Use real multi-samples (smplr) when online
        </label>
      </div>

      {/* 3. Station PA Acoustics */}
      <div className="panel-section">
        <div className="panel-header">
          <span className="panel-title">
            <Radio size={13} color="#00A7E3" />
            Station PA Acoustics · 放送音響
          </span>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 6 }}>
          {(
            [
              ["studio", "Studio", "原音"],
              ["platform-pa", "Platform PA", "ホーム"],
              ["concourse", "Concourse", "構内"],
            ] as Array<[PAProfile, string, string]>
          ).map(([id, en, ja]) => (
            <button
              key={id}
              type="button"
              className={`btn ${paProfile === id ? "btn-active" : ""}`}
              style={{
                flexDirection: "column",
                gap: 1,
                padding: "6px 4px",
                justifyContent: "center",
              }}
              onClick={() => onChangePAProfile(id)}
            >
              <span style={{ fontSize: 11.5 }}>{en}</span>
              <span className="jp" style={{ fontSize: 10, opacity: 0.78 }}>
                {ja}
              </span>
            </button>
          ))}
        </div>
      </div>

      {/* 4. Custom SoundFont (.sf2) & WAV Sample Loader */}
      <div className="panel-section">
        <div className="panel-header">
          <span className="panel-title">
            <FileAudio size={13} color="#F15A22" />
            Custom .SF2 / .WAV Samples
          </span>
        </div>
        <div className="dropzone-box">
          <div style={{ display: "flex", gap: 6 }}>
            <button
              type="button"
              className="btn"
              style={{ flex: 1, justifyContent: "center" }}
              onClick={() => sf2InputRef.current?.click()}
            >
              <Upload size={13} />
              Load .SF2
            </button>
            <button
              type="button"
              className="btn"
              style={{ flex: 1, justifyContent: "center" }}
              onClick={() => sampleInputRef.current?.click()}
            >
              <Upload size={13} />
              Load .WAV
            </button>
          </div>
          <input
            ref={sf2InputRef}
            type="file"
            accept=".sf2"
            hidden
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) onLoadSF2File(file);
              e.target.value = "";
            }}
          />
          <input
            ref={sampleInputRef}
            type="file"
            accept=".wav,.mp3,.ogg,.flac,.m4a"
            hidden
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) onLoadCustomSampleFile(file);
              e.target.value = "";
            }}
          />

          {loadedSF2 && (
            <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              <span style={{ fontSize: 11, color: "#b5eb7b" }}>
                SF2 Loaded: <strong>{loadedSF2.name}</strong> ({loadedSF2.presets.length} presets)
              </span>
              <select
                className="select-ctrl"
                value={activeTrack.sourceMode === "sf2" ? activeTrack.sf2PresetKey ?? "" : ""}
                onChange={(e) => {
                  const key = e.target.value;
                  if (!key) {
                    onUpdateTrack(activeTrack.id, { sourceMode: "bank" });
                  } else {
                    onUpdateTrack(activeTrack.id, {
                      sourceMode: "sf2",
                      sf2PresetKey: key,
                    });
                  }
                }}
              >
                <option value="">-- Assign SF2 preset to {activeTrack.name} --</option>
                {loadedSF2.presets.map((p) => (
                  <option key={p.key} value={p.key}>
                    [{p.key}] {p.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          {customSamples.length > 0 && (
            <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              <span style={{ fontSize: 11, color: "#79d8ff" }}>
                Custom Pitched Samples ({customSamples.length})
              </span>
              <select
                className="select-ctrl"
                value={
                  activeTrack.sourceMode === "sample"
                    ? activeTrack.customSampleId ?? ""
                    : ""
                }
                onChange={(e) => {
                  const id = e.target.value;
                  if (!id) {
                    onUpdateTrack(activeTrack.id, { sourceMode: "bank" });
                  } else {
                    onUpdateTrack(activeTrack.id, {
                      sourceMode: "sample",
                      customSampleId: id,
                    });
                  }
                }}
              >
                <option value="">-- Assign .WAV sample to {activeTrack.name} --</option>
                {customSamples.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} (Root C4)
                  </option>
                ))}
              </select>
            </div>
          )}

          {!loadedSF2 && customSamples.length === 0 && (
            <span style={{ fontSize: 11, color: "#76808f", lineHeight: 1.4 }}>
              Drop GeneralUser GS, Roland SC-55/SC-88, DX7 `.sf2` banks, or single `.wav` chime samples to play across the piano roll.
            </span>
          )}
        </div>
      </div>
    </aside>
  );
};
