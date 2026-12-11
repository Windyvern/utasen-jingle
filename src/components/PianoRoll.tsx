import React, { useCallback, useMemo, useRef, useState } from "react";
import {
  isPitchInScale,
  midiToNoteName,
  totalBeats,
  type JingleDocument,
  type JingleNote,
} from "../core/schema";

interface PianoRollProps {
  doc: JingleDocument;
  activeTrackId: string;
  snapDivision: number; // 1 = quarter, 2 = 8th, 4 = 16th, 3 = 8th triplet
  playheadBeat: number;
  isPlaying: boolean;
  activeMidiNotes: Set<number>;
  onAddNote: (midi: number, startBeat: number, durationBeats: number) => void;
  onUpdateNote: (noteId: string, patch: Partial<JingleNote>) => void;
  onDeleteNote: (noteId: string) => void;
  onAuditionPitch: (midi: number) => void;
  onSeekBeat: (beat: number) => void;
}

const MIN_MIDI = 48; // C3
const MAX_MIDI = 84; // C6
const ROW_HEIGHT = 22;
const BEAT_WIDTH = 76;

const BLACK_PCS = new Set([1, 3, 6, 8, 10]);

interface DragState {
  mode: "move" | "resize";
  noteId: string;
  originX: number;
  originY: number;
  origStartBeat: number;
  origDuration: number;
  origMidi: number;
  lastAuditionMidi: number;
}

export const PianoRoll: React.FC<PianoRollProps> = ({
  doc,
  activeTrackId,
  snapDivision,
  playheadBeat,
  isPlaying,
  activeMidiNotes,
  onAddNote,
  onUpdateNote,
  onDeleteNote,
  onAuditionPitch,
  onSeekBeat,
}) => {
  const gridRef = useRef<HTMLDivElement | null>(null);
  const [drag, setDrag] = useState<DragState | null>(null);

  const pitches = useMemo(() => {
    const arr: number[] = [];
    for (let m = MAX_MIDI; m >= MIN_MIDI; m--) arr.push(m);
    return arr;
  }, []);

  const beatsTotal = totalBeats(doc);
  const gridWidth = beatsTotal * BEAT_WIDTH;
  const gridHeight = pitches.length * ROW_HEIGHT;
  const snapStep = 1 / snapDivision;

  const trackColorMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const t of doc.tracks) map.set(t.id, t.color);
    return map;
  }, [doc.tracks]);

  const snapBeat = useCallback(
    (rawBeat: number) => {
      const snapped = Math.round(rawBeat / snapStep) * snapStep;
      return Math.max(0, Math.min(beatsTotal - snapStep, snapped));
    },
    [beatsTotal, snapStep]
  );

  const handleGridMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    if ((e.target as HTMLElement).closest(".note-block")) return;
    const rect = gridRef.current?.getBoundingClientRect();
    if (!rect) return;
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    const rowIdx = Math.floor(y / ROW_HEIGHT);
    const midi = MAX_MIDI - rowIdx;
    if (midi < MIN_MIDI || midi > MAX_MIDI) return;

    const rawBeat = x / BEAT_WIDTH;
    const startBeat = Math.max(
      0,
      Math.min(beatsTotal - snapStep, Math.floor(rawBeat / snapStep) * snapStep)
    );
    const defaultDur = Math.max(snapStep, 0.5);
    onAddNote(midi, startBeat, Math.min(defaultDur, beatsTotal - startBeat));
    onAuditionPitch(midi);
  };

  const handleNoteMouseDown = (
    e: React.MouseEvent,
    note: JingleNote,
    mode: "move" | "resize"
  ) => {
    e.stopPropagation();
    if (e.button === 2) {
      e.preventDefault();
      onDeleteNote(note.id);
      return;
    }
    if (e.button !== 0) return;
    setDrag({
      mode,
      noteId: note.id,
      originX: e.clientX,
      originY: e.clientY,
      origStartBeat: note.startBeat,
      origDuration: note.durationBeats,
      origMidi: note.midi,
      lastAuditionMidi: note.midi,
    });
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (!drag) return;
    const dx = e.clientX - drag.originX;
    const dy = e.clientY - drag.originY;
    const deltaBeats = dx / BEAT_WIDTH;

    if (drag.mode === "move") {
      const deltaSemis = -Math.round(dy / ROW_HEIGHT);
      const nextMidi = Math.max(MIN_MIDI, Math.min(MAX_MIDI, drag.origMidi + deltaSemis));
      const nextStart = snapBeat(drag.origStartBeat + deltaBeats);
      onUpdateNote(drag.noteId, {
        midi: nextMidi,
        startBeat: Math.min(nextStart, Math.max(0, beatsTotal - drag.origDuration)),
      });
      if (nextMidi !== drag.lastAuditionMidi) {
        drag.lastAuditionMidi = nextMidi;
        onAuditionPitch(nextMidi);
      }
    } else {
      const rawDur = drag.origDuration + deltaBeats;
      const snappedDur = Math.max(
        snapStep,
        Math.round(rawDur / snapStep) * snapStep
      );
      onUpdateNote(drag.noteId, {
        durationBeats: Math.min(snappedDur, beatsTotal - drag.origStartBeat),
      });
    }
  };

  const handleMouseUp = () => {
    if (drag) setDrag(null);
  };

  const handleRulerClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const beat = Math.max(0, Math.min(beatsTotal, x / BEAT_WIDTH));
    onSeekBeat(beat);
  };

  const vLines = useMemo(() => {
    const lines: Array<{ x: number; kind: "bar" | "beat" | "sub" }> = [];
    const totalSteps = Math.round(beatsTotal * snapDivision);
    for (let s = 0; s <= totalSteps; s++) {
      const beat = s / snapDivision;
      const isBar = Math.abs(beat % doc.beatsPerBar) < 0.001;
      const isBeat = Math.abs(beat % 1) < 0.001;
      lines.push({
        x: beat * BEAT_WIDTH,
        kind: isBar ? "bar" : isBeat ? "beat" : "sub",
      });
    }
    return lines;
  }, [beatsTotal, doc.beatsPerBar, snapDivision]);

  const ghostNotes = doc.notes.filter((n) => n.trackId !== activeTrackId);
  const activeNotes = doc.notes.filter((n) => n.trackId === activeTrackId);

  return (
    <div
      className="pianoroll-container"
      onMouseMove={handleMouseMove}
      onMouseUp={handleMouseUp}
      onMouseLeave={handleMouseUp}
      onContextMenu={(e) => e.preventDefault()}
    >
      <div className="pianoroll-inner" style={{ width: 68 + gridWidth }}>
        {/* Top Measure Ruler */}
        <div className="pianoroll-ruler-row">
          <div className="pianoroll-corner">PITCH</div>
          <div
            className="pianoroll-ruler"
            style={{ width: gridWidth }}
            onClick={handleRulerClick}
            title="Click timeline to seek playhead"
          >
            {Array.from({ length: doc.lengthBars }).map((_, barIdx) => (
              <div
                key={barIdx}
                className="ruler-bar-label"
                style={{ left: barIdx * doc.beatsPerBar * BEAT_WIDTH }}
              >
                BAR {barIdx + 1}
              </div>
            ))}
            <div
              className="playhead-line"
              style={{ left: playheadBeat * BEAT_WIDTH }}
            />
          </div>
        </div>

        {/* Body: Piano Keys + Note Grid */}
        <div className="pianoroll-body">
          <div className="piano-keys-col">
            {pitches.map((midi) => {
              const pc = midi % 12;
              const isBlack = BLACK_PCS.has(pc);
              const isRoot = pc === doc.keyRoot;
              const isLit = activeMidiNotes.has(midi);
              return (
                <div
                  key={midi}
                  className={`piano-key ${isBlack ? "black" : "white"} ${isRoot ? "root" : ""} ${isLit ? "active-key" : ""}`}
                  style={{ height: ROW_HEIGHT }}
                  onMouseDown={() => onAuditionPitch(midi)}
                  title={`Audition ${midiToNoteName(midi)} (MIDI ${midi})`}
                >
                  {pc === 0 || isRoot ? midiToNoteName(midi) : isBlack ? "" : midiToNoteName(midi)}
                </div>
              );
            })}
          </div>

          <div
            ref={gridRef}
            className="note-grid"
            style={{ width: gridWidth, height: gridHeight }}
            onMouseDown={handleGridMouseDown}
          >
            {/* Horizontal Pitch Lanes */}
            {pitches.map((midi, idx) => {
              const pc = midi % 12;
              const isBlack = BLACK_PCS.has(pc);
              const inScale = isPitchInScale(midi, doc.keyRoot, doc.scale);
              const isRoot = pc === doc.keyRoot;
              return (
                <div
                  key={midi}
                  className={`grid-row ${isBlack ? "black-row" : ""} ${inScale && doc.scale !== "chromatic" ? "in-scale" : ""} ${isRoot ? "root-row" : ""}`}
                  style={{ top: idx * ROW_HEIGHT, height: ROW_HEIGHT }}
                />
              );
            })}

            {/* Vertical Beat Lines */}
            {vLines.map((line, idx) => (
              <div
                key={idx}
                className={`grid-vline ${line.kind}`}
                style={{ left: line.x }}
              />
            ))}

            {/* Ghost notes from other tracks */}
            {ghostNotes.map((note) => {
              if (note.midi < MIN_MIDI || note.midi > MAX_MIDI) return null;
              const top = (MAX_MIDI - note.midi) * ROW_HEIGHT + 2;
              const left = note.startBeat * BEAT_WIDTH;
              const width = Math.max(10, note.durationBeats * BEAT_WIDTH - 2);
              const color = trackColorMap.get(note.trackId) ?? "#888";
              return (
                <div
                  key={note.id}
                  className="note-block ghost"
                  style={{
                    top,
                    left,
                    width,
                    height: ROW_HEIGHT - 4,
                    background: color,
                  }}
                />
              );
            })}

            {/* Active Track Editable Notes */}
            {activeNotes.map((note) => {
              if (note.midi < MIN_MIDI || note.midi > MAX_MIDI) return null;
              const top = (MAX_MIDI - note.midi) * ROW_HEIGHT + 2;
              const left = note.startBeat * BEAT_WIDTH;
              const width = Math.max(14, note.durationBeats * BEAT_WIDTH - 2);
              const color = trackColorMap.get(note.trackId) ?? "#80C241";
              const isNotePlaying =
                isPlaying &&
                playheadBeat >= note.startBeat &&
                playheadBeat <= note.startBeat + note.durationBeats;
              return (
                <div
                  key={note.id}
                  className={`note-block ${isNotePlaying ? "playing" : ""}`}
                  style={{
                    top,
                    left,
                    width,
                    height: ROW_HEIGHT - 4,
                    background: color,
                  }}
                  onMouseDown={(e) => handleNoteMouseDown(e, note, "move")}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    onDeleteNote(note.id);
                  }}
                  title={`${midiToNoteName(note.midi)} · Beat ${note.startBeat + 1} · Right-click or double-click to delete`}
                >
                  <span>{width > 26 ? midiToNoteName(note.midi) : ""}</span>
                  <div
                    className="note-resize-handle"
                    onMouseDown={(e) => handleNoteMouseDown(e, note, "resize")}
                    title="Drag to resize note duration"
                  />
                </div>
              );
            })}

            {/* Playhead */}
            <div
              className="playhead-line"
              style={{ left: playheadBeat * BEAT_WIDTH }}
            />
          </div>
        </div>
      </div>
    </div>
  );
};
