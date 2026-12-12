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
  selectedNoteIds: Set<string>;
  toolMode: "draw" | "select";
  onChangeSelection: (next: Set<string>) => void;
  onAddNote: (midi: number, startBeat: number, durationBeats: number) => void;
  onBatchUpdateNotes: (
    updates: Array<{ id: string; patch: Partial<JingleNote> }>,
    commitUndo: boolean
  ) => void;
  onDeleteNotes: (noteIds: string[]) => void;
  onAuditionPitch: (midi: number) => void;
  onSeekBeat: (beat: number) => void;
}

const MIN_MIDI = 48; // C3
const MAX_MIDI = 84; // C6
const ROW_HEIGHT = 22;
const BEAT_WIDTH = 76;
const DRAG_THRESHOLD_PX = 5;

const BLACK_PCS = new Set([1, 3, 6, 8, 10]);

interface NoteOrigin {
  id: string;
  startBeat: number;
  durationBeats: number;
  midi: number;
}

interface NoteDragState {
  kind: "move" | "resize";
  anchorId: string;
  originX: number;
  originY: number;
  origins: NoteOrigin[];
  lastAuditionMidi: number;
  moved: boolean;
}

interface MarqueeState {
  originX: number;
  originY: number;
  currX: number;
  currY: number;
  additive: boolean;
  baseSelection: Set<string>;
  isDragging: boolean;
}

export const PianoRoll: React.FC<PianoRollProps> = ({
  doc,
  activeTrackId,
  snapDivision,
  playheadBeat,
  isPlaying,
  activeMidiNotes,
  selectedNoteIds,
  toolMode,
  onChangeSelection,
  onAddNote,
  onBatchUpdateNotes,
  onDeleteNotes,
  onAuditionPitch,
  onSeekBeat,
}) => {
  const gridRef = useRef<HTMLDivElement | null>(null);
  const [noteDrag, setNoteDrag] = useState<NoteDragState | null>(null);
  const [marquee, setMarquee] = useState<MarqueeState | null>(null);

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

  const ghostNotes = useMemo(
    () => doc.notes.filter((n) => n.trackId !== activeTrackId),
    [doc.notes, activeTrackId]
  );
  const activeNotes = useMemo(
    () => doc.notes.filter((n) => n.trackId === activeTrackId),
    [doc.notes, activeTrackId]
  );

  const selectInRect = useCallback(
    (x1: number, y1: number, x2: number, y2: number, base: Set<string>, additive: boolean) => {
      const left = Math.min(x1, x2);
      const right = Math.max(x1, x2);
      const top = Math.min(y1, y2);
      const bottom = Math.max(y1, y2);

      const next = additive ? new Set(base) : new Set<string>();
      for (const note of activeNotes) {
        if (note.midi < MIN_MIDI || note.midi > MAX_MIDI) continue;
        const nTop = (MAX_MIDI - note.midi) * ROW_HEIGHT + 2;
        const nBottom = nTop + ROW_HEIGHT - 4;
        const nLeft = note.startBeat * BEAT_WIDTH;
        const nRight = nLeft + Math.max(14, note.durationBeats * BEAT_WIDTH - 2);
        const overlaps =
          nRight >= left && nLeft <= right && nBottom >= top && nTop <= bottom;
        if (overlaps) next.add(note.id);
      }
      onChangeSelection(next);
    },
    [activeNotes, onChangeSelection]
  );

  const handleGridMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    if ((e.target as HTMLElement).closest(".note-block")) return;
    const rect = gridRef.current?.getBoundingClientRect();
    if (!rect) return;
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    // Start potential marquee drag; resolved on mouseUp if no drag occurred
    setMarquee({
      originX: x,
      originY: y,
      currX: x,
      currY: y,
      additive: e.shiftKey,
      baseSelection: new Set(selectedNoteIds),
      isDragging: false,
    });
  };

  const handleNoteMouseDown = (
    e: React.MouseEvent,
    note: JingleNote,
    kind: "move" | "resize"
  ) => {
    e.stopPropagation();

    if (e.button === 2) {
      e.preventDefault();
      if (selectedNoteIds.has(note.id) && selectedNoteIds.size > 1) {
        onDeleteNotes(Array.from(selectedNoteIds));
      } else {
        onDeleteNotes([note.id]);
      }
      return;
    }
    if (e.button !== 0) return;

    // Shift+Click toggles individual note membership in multi-selection
    if (e.shiftKey && kind === "move") {
      const next = new Set(selectedNoteIds);
      if (next.has(note.id)) {
        next.delete(note.id);
      } else {
        next.add(note.id);
        onAuditionPitch(note.midi);
      }
      onChangeSelection(next);
      return;
    }

    // If clicking an unselected note, select it alone; if already in multi-selection, move/resize the whole group
    let groupIds: Set<string>;
    if (selectedNoteIds.has(note.id)) {
      groupIds = selectedNoteIds;
    } else {
      groupIds = new Set([note.id]);
      onChangeSelection(groupIds);
    }

    const origins: NoteOrigin[] = activeNotes
      .filter((n) => groupIds.has(n.id))
      .map((n) => ({
        id: n.id,
        startBeat: n.startBeat,
        durationBeats: n.durationBeats,
        midi: n.midi,
      }));

    setNoteDrag({
      kind,
      anchorId: note.id,
      originX: e.clientX,
      originY: e.clientY,
      origins,
      lastAuditionMidi: note.midi,
      moved: false,
    });
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (marquee) {
      const rect = gridRef.current?.getBoundingClientRect();
      if (!rect) return;
      const x = Math.max(0, Math.min(gridWidth, e.clientX - rect.left));
      const y = Math.max(0, Math.min(gridHeight, e.clientY - rect.top));
      const dist = Math.hypot(x - marquee.originX, y - marquee.originY);
      const dragging = marquee.isDragging || dist >= DRAG_THRESHOLD_PX;
      setMarquee((prev) =>
        prev ? { ...prev, currX: x, currY: y, isDragging: dragging } : null
      );
      if (dragging) {
        selectInRect(
          marquee.originX,
          marquee.originY,
          x,
          y,
          marquee.baseSelection,
          marquee.additive
        );
      }
      return;
    }

    if (!noteDrag) return;
    const dx = e.clientX - noteDrag.originX;
    const dy = e.clientY - noteDrag.originY;
    if (!noteDrag.moved && Math.hypot(dx, dy) < 2) return;

    const rawDeltaBeats = dx / BEAT_WIDTH;
    const snappedDeltaBeats = Math.round(rawDeltaBeats / snapStep) * snapStep;

    if (noteDrag.kind === "move") {
      const rawDeltaSemis = -Math.round(dy / ROW_HEIGHT);

      // Clamp group deltas so relative pitch & timing spacing stay intact
      let minDeltaMidi = -Infinity;
      let maxDeltaMidi = Infinity;
      let minDeltaBeat = -Infinity;
      let maxDeltaBeat = Infinity;

      for (const o of noteDrag.origins) {
        minDeltaMidi = Math.max(minDeltaMidi, MIN_MIDI - o.midi);
        maxDeltaMidi = Math.min(maxDeltaMidi, MAX_MIDI - o.midi);
        minDeltaBeat = Math.max(minDeltaBeat, -o.startBeat);
        maxDeltaBeat = Math.min(maxDeltaBeat, beatsTotal - o.durationBeats - o.startBeat);
      }

      const deltaSemis = Math.max(minDeltaMidi, Math.min(maxDeltaMidi, rawDeltaSemis));
      const deltaBeats = Math.max(minDeltaBeat, Math.min(maxDeltaBeat, snappedDeltaBeats));

      const updates = noteDrag.origins.map((o) => ({
        id: o.id,
        patch: {
          midi: o.midi + deltaSemis,
          startBeat: Math.max(0, o.startBeat + deltaBeats),
        },
      }));
      onBatchUpdateNotes(updates, false);

      const anchorOrig = noteDrag.origins.find((o) => o.id === noteDrag.anchorId);
      const nextAnchorMidi = anchorOrig ? anchorOrig.midi + deltaSemis : noteDrag.lastAuditionMidi;
      if (nextAnchorMidi !== noteDrag.lastAuditionMidi) {
        noteDrag.lastAuditionMidi = nextAnchorMidi;
        onAuditionPitch(nextAnchorMidi);
      }
      noteDrag.moved = true;
    } else {
      const updates = noteDrag.origins.map((o) => {
        const nextDur = Math.max(
          snapStep,
          Math.min(beatsTotal - o.startBeat, o.durationBeats + snappedDeltaBeats)
        );
        return {
          id: o.id,
          patch: { durationBeats: nextDur },
        };
      });
      onBatchUpdateNotes(updates, false);
      noteDrag.moved = true;
    }
  };

  const handleMouseUp = () => {
    if (marquee) {
      if (!marquee.isDragging) {
        // Plain click on empty grid without drag
        if (toolMode === "select" || selectedNoteIds.size > 0) {
          if (!marquee.additive) {
            onChangeSelection(new Set());
          }
        } else {
          // Draw mode with no active selection: place a note at clicked pitch & snapped beat
          const rowIdx = Math.floor(marquee.originY / ROW_HEIGHT);
          const midi = MAX_MIDI - rowIdx;
          if (midi >= MIN_MIDI && midi <= MAX_MIDI) {
            const rawBeat = marquee.originX / BEAT_WIDTH;
            const startBeat = Math.max(
              0,
              Math.min(beatsTotal - snapStep, Math.floor(rawBeat / snapStep) * snapStep)
            );
            const defaultDur = Math.max(snapStep, 0.5);
            onAddNote(midi, startBeat, Math.min(defaultDur, beatsTotal - startBeat));
            onAuditionPitch(midi);
          }
        }
      }
      setMarquee(null);
      return;
    }

    if (noteDrag) {
      if (noteDrag.moved) {
        // Finalize move/resize into undo history
        onBatchUpdateNotes([], true);
      }
      setNoteDrag(null);
    }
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

  const marqueeRect =
    marquee && marquee.isDragging
      ? {
          left: Math.min(marquee.originX, marquee.currX),
          top: Math.min(marquee.originY, marquee.currY),
          width: Math.abs(marquee.currX - marquee.originX),
          height: Math.abs(marquee.currY - marquee.originY),
        }
      : null;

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
            className={`note-grid ${toolMode === "select" ? "select-cursor" : ""}`}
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
              const isSelected = selectedNoteIds.has(note.id);
              const isNotePlaying =
                isPlaying &&
                playheadBeat >= note.startBeat &&
                playheadBeat <= note.startBeat + note.durationBeats;
              return (
                <div
                  key={note.id}
                  className={`note-block ${isSelected ? "selected" : ""} ${isNotePlaying ? "playing" : ""}`}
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
                    onDeleteNotes([note.id]);
                  }}
                  title={`${midiToNoteName(note.midi)} · Shift+Click to multi-select · Right-click or Del to delete`}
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

            {/* Marquee Selection Box */}
            {marqueeRect && (
              <div
                className="marquee-box"
                style={{
                  left: marqueeRect.left,
                  top: marqueeRect.top,
                  width: marqueeRect.width,
                  height: marqueeRect.height,
                }}
              />
            )}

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
