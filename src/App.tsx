import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Copy,
  Database,
  Download,
  FileAudio,
  FolderOpen,
  HardDrive,
  Keyboard,
  MousePointer2,
  Pencil,
  Play,
  Redo2,
  Repeat,
  RotateCcw,
  Square,
  Trash2,
  Undo2,
  Upload,
} from "lucide-react";
import { evaluateJingleQuality } from "./core/analyzer";
import {
  parseKaramelStemFolder,
  type ParsedKaramelFolder,
} from "./core/chorusExtractor";
import {
  parseKaramelSongMetadata,
  parseLibraryPack,
  SAMPLE_ASSIGNMENTS,
  serializeLibraryPack,
  type LibraryState,
} from "./core/libraryStore";
import {
  exportJingleToMidi,
  importKaramelMelodySnippet,
  importMidiToJingle,
} from "./core/midiCodec";
import { createBlankJingle, STARTER_JINGLES } from "./core/presets";
import {
  jingleDurationSeconds,
  NOTE_NAMES,
  SCALE_LABELS,
  totalBeats,
  type JingleAssignment,
  type JingleDocument,
  type JingleNote,
  type JingleTrack,
  type PAProfile,
  type ScaleId,
  type TrainSoundType,
} from "./core/schema";
import { TrainSoundEngine } from "./core/soundEngine";
import {
  LibraryStorageManager,
  type StorageStatus,
} from "./core/storageAdapter";
import { ChorusPickerModal } from "./components/ChorusPickerModal";
import { LibraryPanel } from "./components/LibraryPanel";
import { PianoRoll } from "./components/PianoRoll";
import { SoundBankRack } from "./components/SoundBankRack";
import { UtasenPreviewBoard } from "./components/UtasenPreviewBoard";

const QWERTY_MIDI_MAP: Record<string, number> = {
  z: 60,
  s: 61,
  x: 62,
  d: 63,
  c: 64,
  v: 65,
  g: 66,
  b: 67,
  h: 68,
  n: 69,
  j: 70,
  m: 71,
  q: 72,
  "2": 73,
  w: 74,
  "3": 75,
  e: 76,
  r: 77,
  "5": 78,
  t: 79,
  "6": 80,
  y: 81,
  "7": 82,
  u: 83,
  i: 84,
};

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function safeSlug(s: string): string {
  return (
    s
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "utasen-jingle"
  );
}

export function App() {
  const engineRef = useRef<TrainSoundEngine | null>(null);
  if (!engineRef.current) {
    engineRef.current = new TrainSoundEngine();
  }
  const engine = engineRef.current;

  const storageRef = useRef<LibraryStorageManager | null>(null);
  if (!storageRef.current) {
    storageRef.current = new LibraryStorageManager();
  }
  const storage = storageRef.current;

  const [library, setLibrary] = useState<LibraryState>(() => ({
    jingles: STARTER_JINGLES,
    assignments: SAMPLE_ASSIGNMENTS,
  }));
  const [doc, setDoc] = useState<JingleDocument>(() => STARTER_JINGLES[0]);
  const [hydrated, setHydrated] = useState<boolean>(false);
  const [storageStatus, setStorageStatus] = useState<StorageStatus>(() =>
    storage.getStatus()
  );
  const [undoStack, setUndoStack] = useState<JingleDocument[]>([]);
  const [redoStack, setRedoStack] = useState<JingleDocument[]>([]);

  const [activeTrackId, setActiveTrackId] = useState<string>(
    () => STARTER_JINGLES[0].tracks[0].id
  );
  const [selectedNoteIds, setSelectedNoteIds] = useState<Set<string>>(() => new Set());
  const [toolMode, setToolMode] = useState<"draw" | "select">("draw");
  const [importedFolder, setImportedFolder] = useState<ParsedKaramelFolder | null>(null);
  const [snapDivision, setSnapDivision] = useState<number>(4); // 1/16th
  const [loopEnabled, setLoopEnabled] = useState<boolean>(true);
  const [qwertyEnabled, setQwertyEnabled] = useState<boolean>(true);
  const [rightTab, setRightTab] = useState<"board" | "library">("board");

  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [playheadBeat, setPlayheadBeat] = useState<number>(0);
  const [activeMidiNotes, setActiveMidiNotes] = useState<Set<number>>(() => new Set());
  const [midiDeviceName, setMidiDeviceName] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string>(
    "Click to add notes · Drag empty area or Shift+Click to multi-select · Del to erase · Space to play"
  );
  const [isExportingWav, setIsExportingWav] = useState<boolean>(false);
  const preDragDocRef = useRef<JingleDocument | null>(null);

  // Engine mirror state
  const [, setEngineTick] = useState(0);
  useEffect(() => {
    return engine.subscribe(() => setEngineTick((v) => v + 1));
  }, [engine]);

  // Subscribe to storage status (IndexedDB / Local Disk / Karamel bridge)
  useEffect(() => {
    return storage.subscribe(setStorageStatus);
  }, [storage]);

  // Hydrate library, last open jingle, and saved custom .sf2/.wav assets on mount
  useEffect(() => {
    let cancelled = false;
    void storage.init().then(async (snap) => {
      if (cancelled) return;
      setLibrary({ jingles: snap.jingles, assignments: snap.assignments });
      const active =
        snap.jingles.find((j) => j.id === snap.activeJingleId) ?? snap.jingles[0];
      if (active) {
        setDoc(active);
        setActiveTrackId(active.tracks[0]?.id ?? "trk-lead");
      }

      // Restore persisted binary SoundFonts & custom WAV samples into engine
      for (const asset of snap.assets) {
        try {
          if (asset.kind === "sf2") {
            engine.loadSoundFontBuffer(asset.data, asset.name);
          } else {
            await engine.loadCustomSampleBuffer(
              asset.data,
              asset.name,
              asset.rootMidi ?? 60,
              asset.id
            );
          }
        } catch {
          // Skip corrupted cached asset without blocking startup
        }
      }
      setHydrated(true);
    });
    return () => {
      cancelled = true;
    };
  }, [engine, storage]);

  // Debounced auto-save: every edit to the current jingle persists automatically to IDB + Disk
  const skipFirstSaveRef = useRef(true);
  useEffect(() => {
    if (!hydrated) return;
    if (skipFirstSaveRef.current) {
      skipFirstSaveRef.current = false;
      return;
    }

    // Keep library list immediately in sync with the edited document
    setLibrary((prev) => {
      const exists = prev.jingles.some((j) => j.id === doc.id);
      const nextJingles = exists
        ? prev.jingles.map((j) => (j.id === doc.id ? doc : j))
        : [doc, ...prev.jingles];
      return { ...prev, jingles: nextJingles };
    });

    const handle = window.setTimeout(() => {
      void storage.saveJingle(doc);
    }, 350);

    return () => window.clearTimeout(handle);
  }, [doc, hydrated, storage]);

  // Sync PA profile with engine
  useEffect(() => {
    engine.setPAProfile(doc.paProfile);
  }, [doc.paProfile, engine]);

  const activeTrack = useMemo(
    () => doc.tracks.find((t) => t.id === activeTrackId) ?? doc.tracks[0],
    [doc.tracks, activeTrackId]
  );

  const quality = useMemo(() => evaluateJingleQuality(doc), [doc]);
  const durationSec = jingleDurationSeconds(doc);
  const beatsTotal = totalBeats(doc);

  const commitDoc = useCallback((updater: (prev: JingleDocument) => JingleDocument) => {
    setDoc((prev) => {
      const next = { ...updater(prev), updatedAt: new Date().toISOString() };
      setUndoStack((u) => [...u.slice(-39), prev]);
      setRedoStack([]);
      return next;
    });
  }, []);

  const handleUndo = useCallback(() => {
    setUndoStack((stack) => {
      if (stack.length === 0) return stack;
      const previous = stack[stack.length - 1];
      setDoc((curr) => {
        setRedoStack((r) => [...r.slice(-39), curr]);
        return previous;
      });
      return stack.slice(0, -1);
    });
  }, []);

  const handleRedo = useCallback(() => {
    setRedoStack((stack) => {
      if (stack.length === 0) return stack;
      const next = stack[stack.length - 1];
      setDoc((curr) => {
        setUndoStack((u) => [...u.slice(-39), curr]);
        return next;
      });
      return stack.slice(0, -1);
    });
  }, []);

  // Flash active MIDI pitch indicator on keyboard
  const flashKey = useCallback((midi: number, ms = 220) => {
    setActiveMidiNotes((prev) => {
      const next = new Set(prev);
      next.add(midi);
      return next;
    });
    setTimeout(() => {
      setActiveMidiNotes((prev) => {
        if (!prev.has(midi)) return prev;
        const next = new Set(prev);
        next.delete(midi);
        return next;
      });
    }, ms);
  }, []);

  const handleAuditionPitch = useCallback(
    (midi: number) => {
      engine.playNote({
        track: activeTrack,
        midi,
        durationSec: 0.36,
        velocity: 0.88,
      });
      flashKey(midi, 260);
    },
    [activeTrack, engine, flashKey]
  );

  // Playback Scheduler (jitter-free Web Audio lookahead)
  const docRef = useRef(doc);
  docRef.current = doc;
  const loopRef = useRef(loopEnabled);
  loopRef.current = loopEnabled;

  const playbackRef = useRef<{
    active: boolean;
    startAudioTime: number;
    startBeatOffset: number;
    lastScheduledBeat: number;
    timerId: number | null;
    rafId: number | null;
  }>({
    active: false,
    startAudioTime: 0,
    startBeatOffset: 0,
    lastScheduledBeat: -0.001,
    timerId: null,
    rafId: null,
  });

  const stopPlayback = useCallback((resetHead = false) => {
    const pb = playbackRef.current;
    pb.active = false;
    if (pb.timerId !== null) window.clearInterval(pb.timerId);
    if (pb.rafId !== null) window.cancelAnimationFrame(pb.rafId);
    pb.timerId = null;
    pb.rafId = null;
    setIsPlaying(false);
    if (resetHead) {
      setPlayheadBeat(0);
    }
  }, []);

  const startPlayback = useCallback(
    (fromBeat = playheadBeat) => {
      stopPlayback(false);
      const ctx = engine.ensureContext();
      const d = docRef.current;
      const total = totalBeats(d);
      const startBeat = fromBeat >= total - 0.05 ? 0 : fromBeat;

      const pb = playbackRef.current;
      pb.active = true;
      pb.startAudioTime = ctx.currentTime + 0.04;
      pb.startBeatOffset = startBeat;
      pb.lastScheduledBeat = startBeat - 0.0001;
      setIsPlaying(true);

      const scheduleWindow = () => {
        if (!pb.active) return;
        const currDoc = docRef.current;
        const secPerBeat = 60 / Math.max(30, currDoc.bpm);
        const spanBeats = totalBeats(currDoc);
        const now = ctx.currentTime;
        const elapsedBeats = (now - pb.startAudioTime) / secPerBeat + pb.startBeatOffset;
        const lookaheadBeats = elapsedBeats + 0.14 / secPerBeat;

        const anySolo = currDoc.tracks.some((t) => t.solo);
        const trackMap = new Map(currDoc.tracks.map((t) => [t.id, t]));

        const scheduleRange = (fromB: number, toB: number, baseTime: number) => {
          for (const note of currDoc.notes) {
            if (note.startBeat > fromB && note.startBeat <= toB) {
              const tr = trackMap.get(note.trackId);
              if (!tr || tr.muted) continue;
              if (anySolo && !tr.solo) continue;
              const when = baseTime + (note.startBeat - pb.startBeatOffset) * secPerBeat;
              if (when >= ctx.currentTime - 0.02) {
                engine.playNote({
                  track: tr,
                  midi: note.midi,
                  startTime: Math.max(ctx.currentTime + 0.002, when),
                  durationSec: Math.max(0.06, note.durationBeats * secPerBeat),
                  velocity: note.velocity,
                });
              }
            }
          }
        };

        if (lookaheadBeats <= spanBeats) {
          scheduleRange(pb.lastScheduledBeat, lookaheadBeats, pb.startAudioTime);
          pb.lastScheduledBeat = lookaheadBeats;
        } else {
          scheduleRange(pb.lastScheduledBeat, spanBeats, pb.startAudioTime);
          if (loopRef.current) {
            const cycleSec = (spanBeats - pb.startBeatOffset) * secPerBeat;
            pb.startAudioTime += cycleSec;
            pb.startBeatOffset = 0;
            pb.lastScheduledBeat = -0.0001;
            const wrappedLookahead =
              (now - pb.startAudioTime) / secPerBeat + 0.14 / secPerBeat;
            if (wrappedLookahead > 0) {
              scheduleRange(-0.0001, wrappedLookahead, pb.startAudioTime);
              pb.lastScheduledBeat = wrappedLookahead;
            }
          } else if (elapsedBeats >= spanBeats + 0.15) {
            stopPlayback(true);
            return;
          } else {
            pb.lastScheduledBeat = spanBeats;
          }
        }
      };

      const animatePlayhead = () => {
        if (!pb.active) return;
        const currDoc = docRef.current;
        const secPerBeat = 60 / Math.max(30, currDoc.bpm);
        const spanBeats = totalBeats(currDoc);
        const rawBeat =
          (ctx.currentTime - pb.startAudioTime) / secPerBeat + pb.startBeatOffset;
        const clamped = Math.max(0, Math.min(spanBeats, rawBeat));
        setPlayheadBeat(clamped);
        pb.rafId = window.requestAnimationFrame(animatePlayhead);
      };

      scheduleWindow();
      pb.timerId = window.setInterval(scheduleWindow, 25);
      pb.rafId = window.requestAnimationFrame(animatePlayhead);
    },
    [engine, playheadBeat, stopPlayback]
  );

  useEffect(() => {
    return () => stopPlayback(false);
  }, [stopPlayback]);

  // Web MIDI API hardware controller listener
  useEffect(() => {
    const nav = navigator as Navigator & {
      requestMIDIAccess?: () => Promise<{
        inputs: Map<
          string,
          {
            name?: string;
            onmidimessage: ((ev: { data: Uint8Array }) => void) | null;
          }
        >;
      }>;
    };
    if (!nav.requestMIDIAccess) return;
    let cancelled = false;
    nav
      .requestMIDIAccess()
      .then((access) => {
        if (cancelled) return;
        for (const input of access.inputs.values()) {
          setMidiDeviceName(input.name ?? "MIDI Controller");
          input.onmidimessage = (ev) => {
            if (!ev.data || ev.data.length < 3) return;
            const [status, note, velocity] = ev.data;
            const cmd = status & 0xf0;
            if (cmd === 0x90 && velocity > 0) {
              handleAuditionPitch(note);
            }
          };
        }
      })
      .catch(() => {
        // Web MIDI unavailable or denied
      });
    return () => {
      cancelled = true;
    };
  }, [handleAuditionPitch]);

  // Note editing handlers (single & multi-selection)
  const handleAddNote = useCallback(
    (midi: number, startBeat: number, durationBeats: number) => {
      const note: JingleNote = {
        id: `n-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        trackId: activeTrack.id,
        midi,
        startBeat,
        durationBeats,
        velocity: 0.88,
      };
      commitDoc((prev) => ({ ...prev, notes: [...prev.notes, note] }));
    },
    [activeTrack.id, commitDoc]
  );

  const handleBatchUpdateNotes = useCallback(
    (
      updates: Array<{ id: string; patch: Partial<JingleNote> }>,
      commitUndo: boolean
    ) => {
      if (commitUndo) {
        if (preDragDocRef.current) {
          const snapshot = preDragDocRef.current;
          preDragDocRef.current = null;
          setUndoStack((u) => [...u.slice(-39), snapshot]);
          setRedoStack([]);
        }
        return;
      }
      if (updates.length === 0) return;
      const patchMap = new Map(updates.map((u) => [u.id, u.patch]));
      setDoc((prev) => {
        if (!preDragDocRef.current) {
          preDragDocRef.current = prev;
        }
        return {
          ...prev,
          updatedAt: new Date().toISOString(),
          notes: prev.notes.map((n) => {
            const patch = patchMap.get(n.id);
            return patch ? { ...n, ...patch } : n;
          }),
        };
      });
    },
    []
  );

  const handleDeleteNotes = useCallback(
    (noteIds: string[]) => {
      if (noteIds.length === 0) return;
      const removeSet = new Set(noteIds);
      commitDoc((prev) => ({
        ...prev,
        notes: prev.notes.filter((n) => !removeSet.has(n.id)),
      }));
      setSelectedNoteIds((prev) => {
        const next = new Set(prev);
        for (const id of noteIds) next.delete(id);
        return next;
      });
      if (noteIds.length > 1) {
        setStatusMessage(`Deleted ${noteIds.length} selected notes`);
      }
    },
    [commitDoc]
  );

  const handleDuplicateSelected = useCallback(() => {
    const selected = doc.notes.filter(
      (n) => n.trackId === activeTrack.id && selectedNoteIds.has(n.id)
    );
    if (selected.length === 0) return;

    const minStart = Math.min(...selected.map((n) => n.startBeat));
    const maxEnd = Math.max(...selected.map((n) => n.startBeat + n.durationBeats));
    const shift = Math.max(0.5, maxEnd - minStart);
    const maxBeat = totalBeats(doc);

    const clones: JingleNote[] = [];
    selected.forEach((n, idx) => {
      const nextStart = n.startBeat + shift;
      if (nextStart >= maxBeat) return;
      clones.push({
        ...n,
        id: `dup-${Date.now().toString(36)}-${idx}`,
        startBeat: nextStart,
        durationBeats: Math.min(n.durationBeats, maxBeat - nextStart),
      });
    });

    if (clones.length === 0) {
      setStatusMessage("No room after selection to duplicate — extend Length (bars).");
      return;
    }

    commitDoc((prev) => ({ ...prev, notes: [...prev.notes, ...clones] }));
    setSelectedNoteIds(new Set(clones.map((c) => c.id)));
    setStatusMessage(`Duplicated ${clones.length} note${clones.length > 1 ? "s" : ""}`);
  }, [activeTrack.id, commitDoc, doc, selectedNoteIds]);

  const handleUpdateTrack = useCallback(
    (trackId: string, patch: Partial<JingleTrack>) => {
      commitDoc((prev) => ({
        ...prev,
        tracks: prev.tracks.map((t) => (t.id === trackId ? { ...t, ...patch } : t)),
      }));
    },
    [commitDoc]
  );

  const handleTransposeActiveTrack = useCallback(
    (semitones: number) => {
      const hasSel = selectedNoteIds.size > 0;
      commitDoc((prev) => ({
        ...prev,
        notes: prev.notes.map((n) => {
          if (n.trackId !== activeTrack.id) return n;
          if (hasSel && !selectedNoteIds.has(n.id)) return n;
          return { ...n, midi: Math.max(36, Math.min(96, n.midi + semitones)) };
        }),
      }));
      const targetLabel = hasSel
        ? `${selectedNoteIds.size} selected note${selectedNoteIds.size > 1 ? "s" : ""}`
        : activeTrack.name;
      setStatusMessage(
        `Transposed ${targetLabel} by ${semitones > 0 ? `+${semitones}` : semitones} semitones`
      );
    },
    [activeTrack.id, activeTrack.name, commitDoc, selectedNoteIds]
  );

  const handleClearActiveTrack = useCallback(() => {
    commitDoc((prev) => ({
      ...prev,
      notes: prev.notes.filter((n) => n.trackId !== activeTrack.id),
    }));
    setSelectedNoteIds(new Set());
    setStatusMessage(`Cleared notes on ${activeTrack.name}`);
  }, [activeTrack.id, activeTrack.name, commitDoc]);

  // Keyboard shortcuts (Space play/stop, Ctrl+Z/Y undo/redo, Ctrl+A/D, Del, Arrows, QWERTY piano)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInput =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT");
      if (isInput) return;

      if (e.code === "Space") {
        e.preventDefault();
        if (playbackRef.current.active) {
          stopPlayback(false);
        } else {
          startPlayback(playheadBeat);
        }
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") {
        e.preventDefault();
        handleRedo();
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "a") {
        e.preventDefault();
        const allIds = docRef.current.notes
          .filter((n) => n.trackId === activeTrack.id)
          .map((n) => n.id);
        setSelectedNoteIds(new Set(allIds));
        setStatusMessage(`Selected ${allIds.length} notes on ${activeTrack.name}`);
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "d") {
        e.preventDefault();
        handleDuplicateSelected();
        return;
      }

      if (e.key === "Escape" && selectedNoteIds.size > 0) {
        e.preventDefault();
        setSelectedNoteIds(new Set());
        return;
      }

      if (
        (e.key === "Delete" || e.key === "Backspace") &&
        selectedNoteIds.size > 0
      ) {
        e.preventDefault();
        handleDeleteNotes(Array.from(selectedNoteIds));
        return;
      }

      if (
        (e.key === "ArrowUp" || e.key === "ArrowDown") &&
        selectedNoteIds.size > 0
      ) {
        e.preventDefault();
        const step = e.shiftKey ? 12 : 1;
        handleTransposeActiveTrack(e.key === "ArrowUp" ? step : -step);
        return;
      }

      if (qwertyEnabled && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const midi = QWERTY_MIDI_MAP[e.key.toLowerCase()];
        if (midi !== undefined) {
          handleAuditionPitch(midi);
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    activeTrack.id,
    activeTrack.name,
    handleAuditionPitch,
    handleDeleteNotes,
    handleDuplicateSelected,
    handleRedo,
    handleTransposeActiveTrack,
    handleUndo,
    playheadBeat,
    qwertyEnabled,
    selectedNoteIds,
    startPlayback,
    stopPlayback,
  ]);

  // Export / Import MIDI, WAV & Karamel Stem Folder
  const midiImportRef = useRef<HTMLInputElement | null>(null);
  const folderImportRef = useRef<HTMLInputElement | null>(null);

  const handleImportKaramelFolder = async (fileList: FileList) => {
    try {
      const inputs = Array.from(fileList).map((f) => ({
        name: f.name,
        relativePath: (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name,
        text: () => f.text(),
      }));
      const parsed = await parseKaramelStemFolder(inputs);
      if (parsed.vocalNotes.length === 0) {
        setStatusMessage(
          `No vocal notes found in "${parsed.folderName}". Make sure melody.json or stems_midi.json exists in the folder.`
        );
        return;
      }
      stopPlayback(false);
      setImportedFolder(parsed);
      setStatusMessage(
        `Scanned "${parsed.folderName}" (${parsed.bpm} BPM · ${parsed.candidates.length} chorus candidates)`
      );
    } catch (err) {
      setStatusMessage(
        `Stem folder import failed: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  };

  const handleExportMidi = () => {
    const bytes = exportJingleToMidi(doc);
    downloadBlob(
      new Blob([bytes.buffer as ArrayBuffer], { type: "audio/midi" }),
      `${safeSlug(`${doc.stationCode}-${doc.title}`)}.mid`
    );
    setStatusMessage(`Exported Standard MIDI File (${doc.stationCode}.mid)`);
  };

  const handleImportMidiFile = async (file: File) => {
    try {
      const buf = await file.arrayBuffer();
      const imported = importMidiToJingle(buf, file.name);
      stopPlayback(true);
      setDoc(imported);
      setActiveTrackId(imported.tracks[0].id);
      setSelectedNoteIds(new Set());
      void storage.saveJingle(imported);
      setStatusMessage(`Imported MIDI "${file.name}" (${imported.notes.length} notes)`);
    } catch (err) {
      setStatusMessage(
        `MIDI import failed: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  };

  const handleExportWav = async () => {
    setIsExportingWav(true);
    setStatusMessage("Rendering stereo WAV with station PA acoustics…");
    try {
      const wavBlob = await engine.renderJingleToWav(doc);
      downloadBlob(wavBlob, `${safeSlug(`${doc.stationCode}-${doc.title}`)}.wav`);
      setStatusMessage(`Rendered 44.1kHz stereo WAV (${doc.paProfile} acoustics)`);
    } catch (err) {
      setStatusMessage(
        `WAV render failed: ${err instanceof Error ? err.message : String(err)}`
      );
    } finally {
      setIsExportingWav(false);
    }
  };

  // Library management handlers
  const handleSaveCurrentToLibrary = () => {
    setLibrary((prev) => {
      const exists = prev.jingles.some((j) => j.id === doc.id);
      const nextJingles = exists
        ? prev.jingles.map((j) => (j.id === doc.id ? doc : j))
        : [doc, ...prev.jingles];
      return { ...prev, jingles: nextJingles };
    });
    void storage.saveJingle(doc);
    setStatusMessage(`Saved "${doc.title}" to Utasen library`);
  };

  const handleLoadJingle = (target: JingleDocument) => {
    stopPlayback(true);
    void storage.saveJingle(doc);
    setDoc(target);
    setActiveTrackId(target.tracks[0]?.id ?? "trk-lead");
    setSelectedNoteIds(new Set());
    void storage.saveActiveJingleId(target.id);
    setStatusMessage(`Loaded ${target.stationCode} · ${target.title}`);
  };

  const handleCreateBlank = () => {
    stopPlayback(true);
    const num = String(library.jingles.length + 1).padStart(2, "0");
    const blank = createBlankJingle(`Station Jingle ${num}`, `UT-${num}`);
    setDoc(blank);
    setActiveTrackId(blank.tracks[0].id);
    setSelectedNoteIds(new Set());
    setLibrary((prev) => ({ ...prev, jingles: [blank, ...prev.jingles] }));
    void storage.saveJingle(blank);
    setStatusMessage(`Created blank jingle UT-${num}`);
  };

  const handleDeleteJingle = (id: string) => {
    let nextAssignments: JingleAssignment[] = [];
    setLibrary((prev) => {
      const next = prev.jingles.filter((j) => j.id !== id);
      nextAssignments = prev.assignments.filter((a) => a.jingleId !== id);
      if (id === doc.id && next.length > 0) {
        setDoc(next[0]);
        setActiveTrackId(next[0].tracks[0].id);
        setSelectedNoteIds(new Set());
        void storage.saveActiveJingleId(next[0].id);
      }
      return {
        jingles: next,
        assignments: nextAssignments,
      };
    });
    void storage.deleteJingle(id);
    void storage.saveAssignments(nextAssignments);
  };

  const handleAddAssignment = (
    payload: Omit<JingleAssignment, "id" | "assignedAt">
  ) => {
    handleSaveCurrentToLibrary();
    const assignment: JingleAssignment = {
      ...payload,
      id: `asgn-${Date.now().toString(36)}`,
      assignedAt: new Date().toISOString(),
    };
    setLibrary((prev) => {
      const nextAssignments = [assignment, ...prev.assignments];
      void storage.saveAssignments(nextAssignments);
      return {
        ...prev,
        assignments: nextAssignments,
      };
    });
    setStatusMessage(`Bound "${payload.songTitle}" → ${doc.stationCode}`);
  };

  const handleDeleteAssignment = (id: string) => {
    setLibrary((prev) => {
      const nextAssignments = prev.assignments.filter((a) => a.id !== id);
      void storage.saveAssignments(nextAssignments);
      return {
        ...prev,
        assignments: nextAssignments,
      };
    });
  };

  const handleExportPack = () => {
    const json = serializeLibraryPack(library);
    downloadBlob(
      new Blob([json], { type: "application/json" }),
      "utasen-jingles.utj.json"
    );
    setStatusMessage(
      `Exported Utasen Jingle Pack (${library.jingles.length} jingles, ${library.assignments.length} song bindings)`
    );
  };

  const handleImportPackFile = async (file: File) => {
    try {
      const text = await file.text();
      const pack = parseLibraryPack(text);
      const activeId = pack.jingles[0]?.id ?? doc.id;
      setLibrary({ jingles: pack.jingles, assignments: pack.assignments });
      if (pack.jingles[0]) {
        stopPlayback(true);
        setDoc(pack.jingles[0]);
        setActiveTrackId(pack.jingles[0].tracks[0]?.id ?? "trk-lead");
        setSelectedNoteIds(new Set());
      }
      await storage.replaceAll({
        jingles: pack.jingles,
        assignments: pack.assignments,
        activeJingleId: activeId,
      });
      setStatusMessage(
        `Imported & persisted pack: ${pack.jingles.length} jingles & ${pack.assignments.length} bindings`
      );
    } catch (err) {
      setStatusMessage(
        `Pack import error: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  };

  const handleImportKaramelSongFile = async (file: File) => {
    try {
      const text = await file.text();
      const refs = parseKaramelSongMetadata(text);
      if (refs.length === 0) {
        setStatusMessage("No songs found in JSON file.");
        return;
      }
      handleSaveCurrentToLibrary();
      const created: JingleAssignment[] = refs.map((r, i) => ({
        id: `asgn-${Date.now().toString(36)}-${i}`,
        songUid: r.songUid,
        songTitle: r.title,
        songArtist: r.artist,
        jingleId: doc.id,
        stationCode: doc.stationCode,
        lineColor: activeTrack.color,
        assignedAt: new Date().toISOString(),
      }));
      setLibrary((prev) => {
        const nextAssignments = [...created, ...prev.assignments];
        void storage.saveAssignments(nextAssignments);
        return {
          ...prev,
          assignments: nextAssignments,
        };
      });
      setStatusMessage(`Bound ${created.length} Karamel song(s) to ${doc.stationCode}`);
    } catch (err) {
      setStatusMessage(
        `Karamel song.json error: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  };

  const handleImportKaramelMelodyFile = async (file: File) => {
    try {
      const text = await file.text();
      const raw = JSON.parse(text) as Record<string, unknown>;
      const snippet = importKaramelMelodySnippet(raw, {
        title: file.name.replace(/\.json$/i, ""),
        lengthBars: 4,
      });
      stopPlayback(true);
      setDoc(snippet);
      setActiveTrackId(snippet.tracks[0].id);
      setSelectedNoteIds(new Set());
      void storage.saveJingle(snippet);
      setStatusMessage(
        `Extracted ${snippet.notes.length} vocal motif notes from Karamel melody JSON`
      );
    } catch (err) {
      setStatusMessage(
        `Melody JSON error: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  };

  const handleLoadSF2File = async (file: File) => {
    try {
      const buffer = await file.arrayBuffer();
      const name = file.name.replace(/\.sf2$/i, "");
      const parsed = engine.loadSoundFontBuffer(buffer, name);
      await storage.saveBinaryAsset({
        id: "sf2-primary",
        kind: "sf2",
        name: parsed.name || name,
        mimeType: "application/octet-stream",
        data: buffer,
        savedAt: new Date().toISOString(),
      });
      setStatusMessage(
        `Loaded & saved SoundFont "${parsed.name}" (${parsed.presets.length} presets)`
      );
    } catch (err) {
      setStatusMessage(
        `SF2 load error: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  };

  const handleLoadCustomSampleFile = async (file: File) => {
    try {
      const buffer = await file.arrayBuffer();
      const name = file.name.replace(/\.(wav|mp3|ogg|flac|m4a)$/i, "");
      const sample = await engine.loadCustomSampleBuffer(buffer, name, 60);
      await storage.saveBinaryAsset({
        id: sample.id,
        kind: "sample",
        name: sample.name,
        rootMidi: sample.rootMidi,
        mimeType: file.type || "audio/wav",
        data: buffer,
        savedAt: new Date().toISOString(),
      });
      handleUpdateTrack(activeTrack.id, {
        sourceMode: "sample",
        customSampleId: sample.id,
      });
      setStatusMessage(
        `Loaded & saved pitched sample "${sample.name}" on ${activeTrack.name}`
      );
    } catch (err) {
      setStatusMessage(
        `Sample decode error: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  };

  const stationPrefix = (doc.stationCode.split("-")[0] || "UT").slice(0, 2);
  const stationNum = (doc.stationCode.split("-")[1] || "01").slice(0, 2);
  const leadColor = doc.tracks[0]?.color ?? "#80C241";

  return (
    <div className="app-shell">
      {/* Utasen Top Platform Header */}
      <header className="station-header" style={{ borderBottomColor: leadColor }}>
        <div className="station-badge" style={{ borderColor: leadColor }}>
          <span className="station-badge-prefix">{stationPrefix}</span>
          <span className="station-badge-num">{stationNum}</span>
        </div>

        <div className="station-title-block">
          <div className="station-kicker">
            <span className="jp">歌線 · 発車メロディ制作スタジオ</span>
            <span>UTASEN JINGLE STUDIO</span>
          </div>
          <div className="station-title-row">
            <input
              type="text"
              className="station-code-input"
              value={doc.stationCode}
              onChange={(e) =>
                setDoc((prev) => ({
                  ...prev,
                  stationCode: e.target.value.toUpperCase().slice(0, 6),
                }))
              }
              title="Utasen Station Code (e.g. UT-01)"
            />
            <input
              type="text"
              className="station-title-input"
              value={doc.title}
              onChange={(e) =>
                setDoc((prev) => ({ ...prev, title: e.target.value }))
              }
              title="Jingle title"
            />
          </div>
        </div>

        <div className="header-actions">
          <span
            className={`status-chip ${storageStatus.saving ? "loading" : storageStatus.mode === "disk+idb" || storageStatus.mode === "karamel-kpack" ? "sampled" : "synth"}`}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 5,
              padding: "5px 8px",
            }}
            title={
              storageStatus.mode === "disk+idb"
                ? `Auto-saving JSON + MIDI + samples to local disk (${storageStatus.diskPath}) & IndexedDB`
                : storageStatus.mode === "karamel-kpack"
                  ? `Connected to Karamel library (${storageStatus.diskPath})`
                  : "Auto-saving jingles & samples to browser IndexedDB"
            }
          >
            {storageStatus.mode === "disk+idb" ||
            storageStatus.mode === "karamel-kpack" ? (
              <HardDrive size={12} />
            ) : (
              <Database size={12} />
            )}
            {storageStatus.mode === "karamel-kpack"
              ? "KARAMEL"
              : storageStatus.mode === "disk+idb"
                ? "DISK + IDB"
                : "BROWSER IDB"}
            {" · "}
            {storageStatus.saving ? "SAVING…" : "AUTO-SAVED"}
          </span>

          <select
            className="select-ctrl"
            value={doc.id}
            onChange={(e) => {
              const found = library.jingles.find((j) => j.id === e.target.value);
              if (found) handleLoadJingle(found);
            }}
            title="Switch jingle preset or saved composition"
          >
            {library.jingles.map((j) => (
              <option key={j.id} value={j.id}>
                {j.stationCode} · {j.title}
              </option>
            ))}
          </select>

          <button
            type="button"
            className="btn"
            onClick={() => folderImportRef.current?.click()}
            title="Import a Karamel stem folder (e.g. stems/37) to pick the chorus & BPM"
          >
            <FolderOpen size={14} />
            Stem Folder
          </button>
          <input
            ref={folderImportRef}
            type="file"
            multiple
            hidden
            {...({ webkitdirectory: "", directory: "" } as Record<string, string>)}
            onChange={(e) => {
              if (e.target.files && e.target.files.length > 0) {
                void handleImportKaramelFolder(e.target.files);
              }
              e.target.value = "";
            }}
          />

          <button
            type="button"
            className="btn"
            onClick={() => midiImportRef.current?.click()}
            title="Import Standard MIDI File (.mid)"
          >
            <Upload size={14} />
            Import .MID
          </button>
          <input
            ref={midiImportRef}
            type="file"
            accept=".mid,.midi"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleImportMidiFile(f);
              e.target.value = "";
            }}
          />

          <button
            type="button"
            className="btn btn-primary"
            onClick={handleExportMidi}
            title="Export Standard MIDI File (.mid)"
          >
            <Download size={14} />
            Export .MID
          </button>

          <button
            type="button"
            className="btn btn-yellow"
            disabled={isExportingWav}
            onClick={() => void handleExportWav()}
            title="Render offline stereo WAV with current PA acoustics"
          >
            <FileAudio size={14} />
            {isExportingWav ? "Rendering…" : "Export .WAV"}
          </button>
        </div>
      </header>

      {/* Transport & Musical Parameters Bar */}
      <div className="transport-bar">
        <div className="transport-group">
          <button
            type="button"
            className={`btn ${isPlaying ? "btn-yellow" : "btn-primary"}`}
            onClick={() => (isPlaying ? stopPlayback(false) : startPlayback(playheadBeat))}
          >
            {isPlaying ? <Square size={14} /> : <Play size={14} />}
            {isPlaying ? "Stop" : "Play"}
          </button>
          <button
            type="button"
            className="btn btn-icon"
            onClick={() => stopPlayback(true)}
            title="Rewind to bar 1"
          >
            <RotateCcw size={14} />
          </button>
          <button
            type="button"
            className={`btn ${loopEnabled ? "btn-active" : ""}`}
            onClick={() => setLoopEnabled((v) => !v)}
            title="Toggle loop playback"
          >
            <Repeat size={14} />
            Loop
          </button>
        </div>

        <div className="transport-group">
          <span className="ctrl-label">BPM</span>
          <input
            type="number"
            className="input-ctrl mono"
            style={{ width: 64 }}
            min={60}
            max={200}
            value={doc.bpm}
            onChange={(e) =>
              commitDoc((prev) => ({
                ...prev,
                bpm: Math.max(60, Math.min(200, Number(e.target.value) || 120)),
              }))
            }
          />
          <span className="ctrl-label">Bars</span>
          <select
            className="select-ctrl mono"
            value={doc.lengthBars}
            onChange={(e) =>
              commitDoc((prev) => ({
                ...prev,
                lengthBars: Number(e.target.value),
              }))
            }
          >
            {[2, 3, 4, 6, 8].map((b) => (
              <option key={b} value={b}>
                {b} bars
              </option>
            ))}
          </select>

          <div
            className={`timer-pill ${durationSec >= 4.8 && durationSec <= 12.2 ? "ideal" : "warn"}`}
            title="Japanese station departure jingles typically run 5–12 seconds"
          >
            <span>{durationSec.toFixed(1)}s</span>
            <span style={{ fontSize: 10, color: "#8f99a8" }}>
              {durationSec >= 4.8 && durationSec <= 12.2 ? "IDEAL" : "CHECK"}
            </span>
          </div>
        </div>

        <div className="transport-group">
          <span className="ctrl-label">Key</span>
          <select
            className="select-ctrl"
            value={doc.keyRoot}
            onChange={(e) =>
              commitDoc((prev) => ({ ...prev, keyRoot: Number(e.target.value) }))
            }
          >
            {NOTE_NAMES.map((name, idx) => (
              <option key={name} value={idx}>
                {name}
              </option>
            ))}
          </select>
          <select
            className="select-ctrl"
            value={doc.scale}
            onChange={(e) =>
              commitDoc((prev) => ({ ...prev, scale: e.target.value as ScaleId }))
            }
          >
            {(Object.keys(SCALE_LABELS) as ScaleId[]).map((id) => (
              <option key={id} value={id}>
                {SCALE_LABELS[id]}
              </option>
            ))}
          </select>
        </div>

        <div className="transport-group" style={{ marginLeft: "auto" }}>
          <button
            type="button"
            className={`btn ${qwertyEnabled ? "btn-active" : ""}`}
            onClick={() => setQwertyEnabled((v) => !v)}
            title="Play train chimes with computer keyboard (Z-M = C4-B4, Q-I = C5-C6)"
          >
            <Keyboard size={14} />
            QWERTY {qwertyEnabled ? "ON" : "OFF"}
          </button>
          {midiDeviceName && (
            <span className="status-chip sampled" title="Hardware Web MIDI input connected">
              MIDI: {midiDeviceName}
            </span>
          )}
        </div>
      </div>

      {/* Main 3-Column Studio Workspace */}
      <div className="studio-workspace">
        {/* Left: Tracks + 4 Train Sound Banks + PA + Custom SF2/WAV */}
        <SoundBankRack
          activeTrack={activeTrack}
          tracks={doc.tracks}
          bankStates={engine.getBankStates()}
          useRealSamples={engine.getUseRealSamples()}
          paProfile={doc.paProfile}
          loadedSF2={engine.getLoadedSF2()}
          customSamples={engine.getCustomSamples()}
          onSelectTrack={(id) => {
            setActiveTrackId(id);
            setSelectedNoteIds(new Set());
          }}
          onUpdateTrack={handleUpdateTrack}
          onPreviewBank={(st: TrainSoundType) => engine.previewBank(st)}
          onToggleRealSamples={(enabled) => engine.setUseRealSamples(enabled)}
          onPreloadSamples={() => {
            setStatusMessage("Fetching real multi-sampled train chime instruments…");
            void engine.preloadAllBanks().then(() => {
              setStatusMessage("Train sound bank samples ready.");
            });
          }}
          onChangePAProfile={(profile: PAProfile) =>
            commitDoc((prev) => ({ ...prev, paProfile: profile }))
          }
          onLoadSF2File={(file) => void handleLoadSF2File(file)}
          onLoadCustomSampleFile={(file) => void handleLoadCustomSampleFile(file)}
        />

        {/* Center: Piano Roll Sequencer */}
        <main className="center-column">
          <div className="pianoroll-toolbar">
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <span
                className="track-dot"
                style={{ background: activeTrack.color }}
              />
              <strong style={{ fontSize: 12.5 }}>{activeTrack.name}</strong>

              <div style={{ display: "inline-flex", gap: 3, marginLeft: 4 }}>
                <button
                  type="button"
                  className={`btn ${toolMode === "draw" ? "btn-active" : ""}`}
                  style={{ padding: "4px 8px", fontSize: 11.5 }}
                  onClick={() => setToolMode("draw")}
                  title="Draw mode: click to place note, drag empty space to marquee-select"
                >
                  <Pencil size={12} />
                  Draw
                </button>
                <button
                  type="button"
                  className={`btn ${toolMode === "select" ? "btn-active" : ""}`}
                  style={{ padding: "4px 8px", fontSize: 11.5 }}
                  onClick={() => setToolMode("select")}
                  title="Select mode: drag area or Shift+Click to multi-select notes"
                >
                  <MousePointer2 size={12} />
                  Select
                </button>
              </div>

              {selectedNoteIds.size > 0 && (
                <span className="status-chip loading">
                  {selectedNoteIds.size} SELECTED
                </span>
              )}

              <span className="ctrl-label" style={{ marginLeft: 4 }}>
                Snap
              </span>
              <select
                className="select-ctrl mono"
                value={snapDivision}
                onChange={(e) => setSnapDivision(Number(e.target.value))}
              >
                <option value={1}>1/4 Beat</option>
                <option value={2}>1/8 Note</option>
                <option value={4}>1/16 Note</option>
                <option value={3}>1/8 Triplet</option>
              </select>
            </div>

            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <button
                type="button"
                className="btn"
                onClick={handleUndo}
                disabled={undoStack.length === 0}
                title="Undo (Ctrl+Z)"
              >
                <Undo2 size={13} />
              </button>
              <button
                type="button"
                className="btn"
                onClick={handleRedo}
                disabled={redoStack.length === 0}
                title="Redo (Ctrl+Y)"
              >
                <Redo2 size={13} />
              </button>
              {selectedNoteIds.size > 0 && (
                <>
                  <button
                    type="button"
                    className="btn"
                    onClick={handleDuplicateSelected}
                    title="Duplicate selected notes (Ctrl+D)"
                  >
                    <Copy size={13} />
                    Dup
                  </button>
                  <button
                    type="button"
                    className="btn btn-danger"
                    onClick={() => handleDeleteNotes(Array.from(selectedNoteIds))}
                    title="Delete selected notes (Del)"
                  >
                    <Trash2 size={13} />
                    Del ({selectedNoteIds.size})
                  </button>
                </>
              )}
              <button
                type="button"
                className="btn"
                onClick={() => handleTransposeActiveTrack(-1)}
                title={
                  selectedNoteIds.size > 0
                    ? "Transpose selected notes down 1 semitone (Down arrow)"
                    : "Transpose active track down 1 semitone"
                }
              >
                <ArrowDown size={13} />
                -1
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => handleTransposeActiveTrack(1)}
                title={
                  selectedNoteIds.size > 0
                    ? "Transpose selected notes up 1 semitone (Up arrow)"
                    : "Transpose active track up 1 semitone"
                }
              >
                <ArrowUp size={13} />
                +1
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => handleTransposeActiveTrack(12)}
                title={
                  selectedNoteIds.size > 0
                    ? "Transpose selected notes up 1 octave (Shift+Up)"
                    : "Transpose active track up 1 octave"
                }
              >
                +Oct
              </button>
              <button
                type="button"
                className="btn btn-danger"
                onClick={handleClearActiveTrack}
                title="Clear all notes from active track"
              >
                <Trash2 size={13} />
                Clear
              </button>
            </div>
          </div>

          <PianoRoll
            doc={doc}
            activeTrackId={activeTrack.id}
            snapDivision={snapDivision}
            playheadBeat={playheadBeat}
            isPlaying={isPlaying}
            activeMidiNotes={activeMidiNotes}
            selectedNoteIds={selectedNoteIds}
            toolMode={toolMode}
            onChangeSelection={setSelectedNoteIds}
            onAddNote={handleAddNote}
            onBatchUpdateNotes={handleBatchUpdateNotes}
            onDeleteNotes={handleDeleteNotes}
            onAuditionPitch={handleAuditionPitch}
            onSeekBeat={(beat) => {
              const clamped = Math.max(0, Math.min(beatsTotal, beat));
              setPlayheadBeat(clamped);
              if (isPlaying) startPlayback(clamped);
            }}
          />
        </main>

        {/* Right: Utasen Departure Board Preview + Quality Check / Library & Karamel Bindings */}
        <aside className="side-column right">
          <div className="tab-bar">
            <button
              type="button"
              className={`tab-btn ${rightTab === "board" ? "active" : ""}`}
              onClick={() => setRightTab("board")}
            >
              Board & Fit Check
            </button>
            <button
              type="button"
              className={`tab-btn ${rightTab === "library" ? "active" : ""}`}
              onClick={() => setRightTab("library")}
            >
              Library ({library.assignments.length})
            </button>
          </div>

          {rightTab === "board" ? (
            <UtasenPreviewBoard
              doc={doc}
              quality={quality}
              playheadBeat={playheadBeat}
              isPlaying={isPlaying}
            />
          ) : (
            <LibraryPanel
              currentDoc={doc}
              jingles={library.jingles}
              assignments={library.assignments}
              onLoadJingle={handleLoadJingle}
              onSaveCurrentToLibrary={handleSaveCurrentToLibrary}
              onCreateBlank={handleCreateBlank}
              onDeleteJingle={handleDeleteJingle}
              onAddAssignment={handleAddAssignment}
              onDeleteAssignment={handleDeleteAssignment}
              onExportPack={handleExportPack}
              onImportPackFile={(f) => void handleImportPackFile(f)}
              onImportKaramelSongFile={(f) => void handleImportKaramelSongFile(f)}
              onImportKaramelMelodyFile={(f) => void handleImportKaramelMelodyFile(f)}
              onImportKaramelFolder={(files) => void handleImportKaramelFolder(files)}
            />
          )}
        </aside>
      </div>

      {importedFolder && (
        <ChorusPickerModal
          folder={importedFolder}
          engine={engine}
          onClose={() => setImportedFolder(null)}
          onConfirm={(motifDoc) => {
            stopPlayback(true);
            setDoc(motifDoc);
            setActiveTrackId(motifDoc.tracks[0].id);
            setSelectedNoteIds(new Set());
            setImportedFolder(null);
            void storage.saveJingle(motifDoc);
            setStatusMessage(
              `Loaded chorus motif "${motifDoc.title}" (${motifDoc.notes.length} notes · ${motifDoc.bpm} BPM)`
            );
          }}
        />
      )}

      {/* Bottom Utasen Safety Line Status Bar */}
      <footer className="platform-footer">
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <div className="safety-blocks" aria-hidden="true">
            {Array.from({ length: 6 }).map((_, i) => (
              <span key={i} className="safety-block" />
            ))}
          </div>
          <span>{statusMessage}</span>
        </div>
        <span className="mono" style={{ fontSize: 11 }}>
          SMF1 · 480 TPQ · utasen-jingle-pack v1
        </span>
      </footer>
    </div>
  );
}

export default App;
