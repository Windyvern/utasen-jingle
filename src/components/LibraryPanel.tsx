import React, { useRef, useState } from "react";
import {
  Download,
  FolderPlus,
  Link2,
  Music2,
  Plus,
  Trash2,
  Upload,
} from "lucide-react";
import type { JingleAssignment, JingleDocument } from "../core/schema";
import { jingleDurationSeconds } from "../core/schema";

interface LibraryPanelProps {
  currentDoc: JingleDocument;
  jingles: JingleDocument[];
  assignments: JingleAssignment[];
  onLoadJingle: (doc: JingleDocument) => void;
  onSaveCurrentToLibrary: () => void;
  onCreateBlank: () => void;
  onDeleteJingle: (id: string) => void;
  onAddAssignment: (assignment: Omit<JingleAssignment, "id" | "assignedAt">) => void;
  onDeleteAssignment: (id: string) => void;
  onExportPack: () => void;
  onImportPackFile: (file: File) => void;
  onImportKaramelSongFile: (file: File) => void;
  onImportKaramelMelodyFile: (file: File) => void;
  onImportKaramelFolder: (files: FileList) => void;
}

const LINE_COLORS = [
  { label: "JY Yamanote", hex: "#80C241" },
  { label: "JC Chūō", hex: "#F15A22" },
  { label: "JK Keihin", hex: "#00A7E3" },
  { label: "JO Osaka", hex: "#E0464F" },
  { label: "JA Saikyō", hex: "#00A88E" },
];

export const LibraryPanel: React.FC<LibraryPanelProps> = ({
  currentDoc,
  jingles,
  assignments,
  onLoadJingle,
  onSaveCurrentToLibrary,
  onCreateBlank,
  onDeleteJingle,
  onAddAssignment,
  onDeleteAssignment,
  onExportPack,
  onImportPackFile,
  onImportKaramelSongFile,
  onImportKaramelMelodyFile,
  onImportKaramelFolder,
}) => {
  const [songUid, setSongUid] = useState("");
  const [songTitle, setSongTitle] = useState("");
  const [songArtist, setSongArtist] = useState("");
  const [lineColor, setLineColor] = useState("#80C241");

  const packInputRef = useRef<HTMLInputElement | null>(null);
  const karamelSongRef = useRef<HTMLInputElement | null>(null);
  const karamelMelodyRef = useRef<HTMLInputElement | null>(null);
  const karamelFolderRef = useRef<HTMLInputElement | null>(null);

  const handleAssignSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!songTitle.trim()) return;
    onAddAssignment({
      songUid:
        songUid.trim() ||
        `karamel-${songTitle
          .trim()
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")}`,
      songTitle: songTitle.trim(),
      songArtist: songArtist.trim() || "Unknown Artist",
      jingleId: currentDoc.id,
      stationCode: currentDoc.stationCode,
      lineColor,
    });
    setSongUid("");
    setSongTitle("");
    setSongArtist("");
  };

  return (
    <div style={{ display: "flex", flexDirection: "column" }}>
      {/* Saved Jingles */}
      <div className="panel-section">
        <div className="panel-header">
          <span className="panel-title">
            <Music2 size={13} color="#80C241" />
            Jingle Library ({jingles.length})
          </span>
          <div style={{ display: "flex", gap: 4 }}>
            <button
              type="button"
              className="btn"
              style={{ padding: "3px 7px", fontSize: 11 }}
              onClick={onSaveCurrentToLibrary}
              title="Save current jingle into library"
            >
              Save
            </button>
            <button
              type="button"
              className="btn btn-icon"
              style={{ padding: "3px 6px" }}
              onClick={onCreateBlank}
              title="New blank jingle"
            >
              <Plus size={13} />
            </button>
          </div>
        </div>

        <div style={{ maxHeight: 205, overflowY: "auto" }}>
          {jingles.map((j) => {
            const isCurrent = j.id === currentDoc.id;
            return (
              <div
                key={j.id}
                className={`library-item ${isCurrent ? "current" : ""}`}
              >
                <div
                  style={{ flex: 1, minWidth: 0, cursor: "pointer" }}
                  onClick={() => onLoadJingle(j)}
                >
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 6,
                      fontSize: 12.5,
                      fontWeight: 700,
                    }}
                  >
                    <span className="mono" style={{ fontSize: 10.5, color: "#80C241" }}>
                      {j.stationCode}
                    </span>
                    <span
                      className="jp"
                      style={{
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {j.title}
                    </span>
                  </div>
                  <div style={{ fontSize: 10.5, color: "#7f8998" }}>
                    {j.bpm} BPM · {jingleDurationSeconds(j).toFixed(1)}s · {j.origin}
                  </div>
                </div>
                {jingles.length > 1 && (
                  <button
                    type="button"
                    className="btn btn-icon btn-danger"
                    style={{ padding: 4 }}
                    onClick={() => onDeleteJingle(j.id)}
                    title="Remove from library"
                  >
                    <Trash2 size={12} />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Karamel Song Assignments */}
      <div className="panel-section">
        <div className="panel-header">
          <span className="panel-title">
            <Link2 size={13} color="#00A7E3" />
            Karamel Song Bindings ({assignments.length})
          </span>
        </div>

        <form
          onSubmit={handleAssignSubmit}
          style={{ display: "flex", flexDirection: "column", gap: 6, marginBottom: 10 }}
        >
          <input
            type="text"
            className="input-ctrl"
            placeholder="Song title (e.g. Cruel Angel's Thesis)"
            value={songTitle}
            onChange={(e) => setSongTitle(e.target.value)}
          />
          <div style={{ display: "flex", gap: 6 }}>
            <input
              type="text"
              className="input-ctrl"
              style={{ flex: 1 }}
              placeholder="Artist"
              value={songArtist}
              onChange={(e) => setSongArtist(e.target.value)}
            />
            <select
              className="select-ctrl"
              value={lineColor}
              onChange={(e) => setLineColor(e.target.value)}
              title="Utasen Line Colour"
            >
              {LINE_COLORS.map((c) => (
                <option key={c.hex} value={c.hex}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>
          <div style={{ display: "flex", gap: 6 }}>
            <input
              type="text"
              className="input-ctrl mono"
              style={{ flex: 1, fontSize: 11 }}
              placeholder="Karamel song_uid (optional)"
              value={songUid}
              onChange={(e) => setSongUid(e.target.value)}
            />
            <button type="submit" className="btn btn-primary" style={{ padding: "5px 10px" }}>
              Bind Current
            </button>
          </div>
        </form>

        <div style={{ maxHeight: 190, overflowY: "auto" }}>
          {assignments.map((a) => {
            const targetJingle = jingles.find((j) => j.id === a.jingleId);
            return (
              <div
                key={a.id}
                className="assignment-card"
                style={{ borderLeftColor: a.lineColor }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                  <span
                    className="jp"
                    style={{ fontSize: 12.5, fontWeight: 700, flex: 1 }}
                  >
                    {a.songTitle}
                  </span>
                  <button
                    type="button"
                    className="btn btn-icon btn-danger"
                    style={{ padding: 3 }}
                    onClick={() => onDeleteAssignment(a.id)}
                    title="Unbind song"
                  >
                    <Trash2 size={11} />
                  </button>
                </div>
                <div style={{ fontSize: 11, color: "#98a3b2" }}>
                  {a.songArtist} · <span className="mono">{a.songUid}</span>
                </div>
                <div style={{ fontSize: 11, color: "#80C241" }}>
                  ♪ {targetJingle ? `${targetJingle.stationCode} ${targetJingle.title}` : a.jingleId}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Pack Export & Karamel Bridges */}
      <div className="panel-section">
        <div className="panel-header">
          <span className="panel-title">
            <FolderPlus size={13} color="#FFD400" />
            Portable Pack & Karamel Bridge
          </span>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <div style={{ display: "flex", gap: 6 }}>
            <button
              type="button"
              className="btn btn-yellow"
              style={{ flex: 1, justifyContent: "center" }}
              onClick={onExportPack}
            >
              <Download size={13} />
              Export .utj.json
            </button>
            <button
              type="button"
              className="btn"
              style={{ flex: 1, justifyContent: "center" }}
              onClick={() => packInputRef.current?.click()}
            >
              <Upload size={13} />
              Import Pack
            </button>
          </div>
          <button
            type="button"
            className="btn btn-primary"
            style={{ justifyContent: "center", fontSize: 12 }}
            onClick={() => karamelFolderRef.current?.click()}
            title="Select a Karamel stem folder (e.g. stems/37) to detect chorus & BPM"
          >
            <FolderPlus size={13} />
            Import Karamel Stem Folder
          </button>
          <div style={{ display: "flex", gap: 6 }}>
            <button
              type="button"
              className="btn"
              style={{ flex: 1, justifyContent: "center", fontSize: 11.5 }}
              onClick={() => karamelSongRef.current?.click()}
              title="Import Karamel portable song.json to bind current jingle"
            >
              Import song.json
            </button>
            <button
              type="button"
              className="btn"
              style={{ flex: 1, justifyContent: "center", fontSize: 11.5 }}
              onClick={() => karamelMelodyRef.current?.click()}
              title="Extract a starter motif from Karamel melody.json or stems_midi.json"
            >
              Single melody.json
            </button>
          </div>
        </div>

        <input
          ref={karamelFolderRef}
          type="file"
          multiple
          hidden
          {...({ webkitdirectory: "", directory: "" } as Record<string, string>)}
          onChange={(e) => {
            if (e.target.files && e.target.files.length > 0) {
              onImportKaramelFolder(e.target.files);
            }
            e.target.value = "";
          }}
        />

        <input
          ref={packInputRef}
          type="file"
          accept=".json,.utj.json"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) onImportPackFile(f);
            e.target.value = "";
          }}
        />
        <input
          ref={karamelSongRef}
          type="file"
          accept=".json"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) onImportKaramelSongFile(f);
            e.target.value = "";
          }}
        />
        <input
          ref={karamelMelodyRef}
          type="file"
          accept=".json"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) onImportKaramelMelodyFile(f);
            e.target.value = "";
          }}
        />
      </div>
    </div>
  );
};
