import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  CheckCircle2,
  FolderOpen,
  Layers,
  Play,
  Sparkles,
  Square,
  X,
} from "lucide-react";
import {
  extractMotifFromFolder,
  type ParsedKaramelFolder,
} from "../core/chorusExtractor";
import {
  NOTE_NAMES,
  type JingleDocument,
  type TrainSoundType,
} from "../core/schema";
import { TRAIN_SOUND_BANK_LIST } from "../core/soundBanks";
import type { TrainSoundEngine } from "../core/soundEngine";

interface ChorusPickerModalProps {
  folder: ParsedKaramelFolder;
  engine: TrainSoundEngine;
  onConfirm: (doc: JingleDocument) => void;
  onClose: () => void;
}

function formatTime(sec: number): string {
  const s = Math.max(0, sec);
  const m = Math.floor(s / 60);
  const rem = s - m * 60;
  return `${m}:${rem < 10 ? "0" : ""}${rem.toFixed(1)}`;
}

export const ChorusPickerModal: React.FC<ChorusPickerModalProps> = ({
  folder,
  engine,
  onConfirm,
  onClose,
}) => {
  const initialStart = folder.candidates[0]?.startSec ?? folder.vocalNotes[0]?.startSec ?? 0;
  const [startSec, setStartSec] = useState<number>(initialStart);
  const [lengthBars, setLengthBars] = useState<number>(4);
  const [soundType, setSoundType] = useState<TrainSoundType>("sh-fm");
  const [activeCandId, setActiveCandId] = useState<string>(
    folder.candidates[0]?.id ?? ""
  );
  const [isAuditioning, setIsAuditioning] = useState<boolean>(false);
  const auditionTimerRef = useRef<number | null>(null);

  const secPerBeat = 60 / Math.max(50, folder.bpm);
  const secPerBar = secPerBeat * 4;
  const windowSec = lengthBars * secPerBar;
  const duration = Math.max(folder.durationSec, startSec + windowSec, 1);

  const previewDoc = useMemo(
    () =>
      extractMotifFromFolder(folder, {
        startSec,
        lengthBars,
        soundType,
        sectionKind: activeCandId ? "chorus" : "custom",
      }),
    [activeCandId, folder, lengthBars, soundType, startSec]
  );

  const stopAudition = () => {
    if (auditionTimerRef.current !== null) {
      window.clearTimeout(auditionTimerRef.current);
      auditionTimerRef.current = null;
    }
    setIsAuditioning(false);
  };

  useEffect(() => {
    return () => stopAudition();
  }, []);

  const handleAudition = () => {
    if (isAuditioning) {
      stopAudition();
      return;
    }
    const leadTrack = previewDoc.tracks[0];
    if (!leadTrack || previewDoc.notes.length === 0) return;

    const now = engine.getCurrentTime() + 0.04;
    const spb = 60 / Math.max(50, previewDoc.bpm);
    for (const note of previewDoc.notes) {
      engine.playNote({
        track: leadTrack,
        midi: note.midi,
        startTime: now + note.startBeat * spb,
        durationSec: Math.max(0.08, note.durationBeats * spb),
        velocity: note.velocity,
      });
    }
    setIsAuditioning(true);
    auditionTimerRef.current = window.setTimeout(() => {
      setIsAuditioning(false);
      auditionTimerRef.current = null;
    }, Math.round(windowSec * 1000) + 450);
  };

  const nudge = (deltaSec: number) => {
    setActiveCandId("");
    setStartSec((prev) =>
      Number(Math.max(0, Math.min(Math.max(0, duration - secPerBar), prev + deltaSec)).toFixed(2))
    );
  };

  const handleRibbonClick = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const clickedSec = ratio * duration;
    // Snap cleanly to nearest half-bar
    const snapped = Math.round(clickedSec / (secPerBar / 2)) * (secPerBar / 2);
    setActiveCandId("");
    setStartSec(Number(Math.max(0, Math.min(Math.max(0, duration - secPerBar), snapped)).toFixed(2)));
  };

  const minMidi = useMemo(() => {
    if (folder.vocalNotes.length === 0) return 48;
    return Math.min(...folder.vocalNotes.map((n) => n.midi)) - 2;
  }, [folder.vocalNotes]);

  const maxMidi = useMemo(() => {
    if (folder.vocalNotes.length === 0) return 76;
    return Math.max(...folder.vocalNotes.map((n) => n.midi)) + 2;
  }, [folder.vocalNotes]);

  const midiSpan = Math.max(12, maxMidi - minMidi);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        {/* Header */}
        <div className="modal-header">
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <FolderOpen size={20} color="#FFD400" />
            <div>
              <div style={{ fontSize: 15, fontWeight: 800 }}>
                Import Karamel Chorus · {folder.title}
              </div>
              <div style={{ fontSize: 12, color: "#9aa5b4" }}>
                {folder.artist} · {folder.bpm} BPM ({folder.bpmSource}) · Est. Key{" "}
                {NOTE_NAMES[folder.estimatedKeyRoot]} {folder.estimatedScale}
              </div>
            </div>
          </div>
          <button type="button" className="btn btn-icon" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        {/* Detected Folder Files & 6-Stem Harmony Capability */}
        <div className="modal-chips-row">
          <span className={`status-chip ${folder.detectedFiles.melodyJson ? "sampled" : ""}`}>
            melody.json {folder.detectedFiles.melodyJson ? "✓" : "—"}
          </span>
          <span className={`status-chip ${folder.detectedFiles.stemFactsJson ? "sampled" : ""}`}>
            stem_facts.json {folder.detectedFiles.stemFactsJson ? "✓" : "—"}
          </span>
          <span className={`status-chip ${folder.detectedFiles.stemsMidiJson ? "sampled" : ""}`}>
            stems_midi.json {folder.detectedFiles.stemsMidiJson ? "✓" : "—"}
          </span>
          <span className={`status-chip ${folder.detectedFiles.analysisOrSongJson ? "sampled" : ""}`}>
            sections/song.json {folder.detectedFiles.analysisOrSongJson ? "✓" : "—"}
          </span>
          <span
            className={`status-chip ${folder.hasSixStemMidi ? "sampled" : folder.hasSixStemAudio ? "synth" : "loading"}`}
            style={{ marginLeft: "auto", display: "inline-flex", alignItems: "center", gap: 4 }}
            title="Future support-instrument arranger: uses 6-stem MIDI (Idea A) when available, else algorithmic arranger (Idea B)"
          >
            <Layers size={11} />
            {folder.hasSixStemMidi
              ? "6-STEM MIDI READY (IDEA A)"
              : folder.hasSixStemAudio
                ? "6-STEM AUDIO FOUND"
                : "MELODY ONLY (IDEA B FALLBACK)"}
          </span>
        </div>

        {/* Full-Song Melody Ribbon */}
        <div className="modal-section">
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              fontSize: 11.5,
              color: "#9aa5b4",
              marginBottom: 6,
            }}
          >
            <span>Click anywhere on the melody ribbon to move the chorus window</span>
            <span className="mono" style={{ color: "#FFD400" }}>
              {formatTime(startSec)} → {formatTime(startSec + windowSec)} ({windowSec.toFixed(1)}s ·{" "}
              {previewDoc.notes.length} notes)
            </span>
          </div>

          <svg
            width="100%"
            height="92"
            viewBox="0 0 640 92"
            className="melody-ribbon-svg"
            onClick={handleRibbonClick}
          >
            {/* Candidate zones */}
            {folder.candidates.map((c) => {
              const x = (c.startSec / duration) * 640;
              const w = Math.max(8, ((c.endSec - c.startSec) / duration) * 640);
              return (
                <rect
                  key={c.id}
                  x={x}
                  y={0}
                  width={w}
                  height={92}
                  fill="rgba(128, 194, 65, 0.14)"
                />
              );
            })}

            {/* Vocal notes */}
            {folder.vocalNotes.map((n, i) => {
              const x = (n.startSec / duration) * 640;
              const w = Math.max(1.5, ((n.endSec - n.startSec) / duration) * 640);
              const y = 82 - ((n.midi - minMidi) / midiSpan) * 72;
              const inWin =
                n.startSec >= startSec - 0.04 && n.startSec < startSec + windowSec;
              return (
                <rect
                  key={i}
                  x={x}
                  y={y}
                  width={w}
                  height={3.2}
                  rx={1.5}
                  fill={inWin ? "#FFD400" : "#6c798c"}
                />
              );
            })}

            {/* Active selection window */}
            <rect
              x={(startSec / duration) * 640}
              y={1}
              width={Math.max(10, (windowSec / duration) * 640)}
              height={90}
              fill="rgba(255, 212, 0, 0.12)"
              stroke="#FFD400"
              strokeWidth="2"
              rx={3}
            />
          </svg>
        </div>

        {/* Detected Chorus / Hook Candidates */}
        <div className="modal-section">
          <div className="panel-title" style={{ marginBottom: 8 }}>
            <Sparkles size={13} color="#FFD400" />
            Detected Chorus & Hook Candidates ({folder.candidates.length})
          </div>
          {folder.candidates.length === 0 ? (
            <div style={{ fontSize: 12, color: "#9aa5b4" }}>
              No vocal melody notes were found in this folder. Make sure Karamel has computed{" "}
              <code>melody.json</code> for this song.
            </div>
          ) : (
            <div className="candidate-grid">
              {folder.candidates.map((c) => {
                const selected = c.id === activeCandId;
                return (
                  <button
                    key={c.id}
                    type="button"
                    className={`candidate-card ${selected ? "selected" : ""}`}
                    onClick={() => {
                      setActiveCandId(c.id);
                      setStartSec(c.startSec);
                    }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", gap: 6 }}>
                      <strong style={{ fontSize: 12.5 }}>{c.label}</strong>
                      <span className="mono" style={{ fontSize: 11, color: "#80C241" }}>
                        {formatTime(c.startSec)}
                      </span>
                    </div>
                    <div style={{ fontSize: 11, color: "#95a1b1", marginTop: 3 }}>
                      {c.reason}
                    </div>
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        marginTop: 5,
                        fontSize: 10.5,
                        color: "#76808f",
                      }}
                    >
                      <span>{c.noteCount} notes</span>
                      <span>Score {c.score}/100</span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Fine-Tune Controls & Audition */}
        <div className="modal-controls-row">
          <div style={{ display: "flex", alignItems: "center", gap: 5 }}>
            <button type="button" className="btn" onClick={() => nudge(-secPerBar)}>
              -1 Bar
            </button>
            <button type="button" className="btn" onClick={() => nudge(-secPerBeat)}>
              -1 Beat
            </button>
            <button type="button" className="btn" onClick={() => nudge(secPerBeat)}>
              +1 Beat
            </button>
            <button type="button" className="btn" onClick={() => nudge(secPerBar)}>
              +1 Bar
            </button>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <select
              className="select-ctrl mono"
              value={lengthBars}
              onChange={(e) => setLengthBars(Number(e.target.value))}
              title="Window length in bars"
            >
              {[2, 3, 4, 6].map((b) => (
                <option key={b} value={b}>
                  {b} bars ({(b * secPerBar).toFixed(1)}s)
                </option>
              ))}
            </select>

            <select
              className="select-ctrl"
              value={soundType}
              onChange={(e) => setSoundType(e.target.value as TrainSoundType)}
              title="Lead train sound bank"
            >
              {TRAIN_SOUND_BANK_LIST.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.code} · {b.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="modal-footer">
          <button
            type="button"
            className={`btn ${isAuditioning ? "btn-yellow" : ""}`}
            disabled={previewDoc.notes.length === 0}
            onClick={handleAudition}
          >
            {isAuditioning ? <Square size={14} /> : <Play size={14} />}
            {isAuditioning ? "Stop Preview" : "Audition Motif"}
          </button>

          <div style={{ display: "flex", gap: 8 }}>
            <button type="button" className="btn" onClick={onClose}>
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={previewDoc.notes.length === 0}
              onClick={() => {
                stopAudition();
                onConfirm(previewDoc);
              }}
            >
              <CheckCircle2 size={14} />
              Load Motif into Piano Roll ({previewDoc.notes.length} notes)
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
