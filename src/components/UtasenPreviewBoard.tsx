import React, { useMemo } from "react";
import { CheckCircle2, AlertTriangle, Info } from "lucide-react";
import {
  jingleDurationSeconds,
  totalBeats,
  type JingleDocument,
  type JingleQualityReport,
} from "../core/schema";

interface UtasenPreviewBoardProps {
  doc: JingleDocument;
  quality: JingleQualityReport;
  playheadBeat: number;
  isPlaying: boolean;
}

const STAFF_COLORS = ["#80C241", "#F08A2E", "#00A7E3", "#FFD400"];

export const UtasenPreviewBoard: React.FC<UtasenPreviewBoardProps> = ({
  doc,
  quality,
  playheadBeat,
  isPlaying,
}) => {
  const beats = totalBeats(doc);
  const progressPct = Math.min(100, Math.max(0, (playheadBeat / Math.max(1, beats)) * 100));
  const totalSec = jingleDurationSeconds(doc);
  const currentSec = (playheadBeat / Math.max(30, doc.bpm)) * 60;

  const staffNotes = useMemo(() => {
    const leadTrack = doc.tracks.find((t) => t.role === "lead") ?? doc.tracks[0];
    const lead = doc.notes
      .filter((n) => n.trackId === leadTrack?.id)
      .sort((a, b) => a.startBeat - b.startBeat);
    const source = lead.length > 0 ? lead : doc.notes;
    return source.slice(0, 14);
  }, [doc.notes, doc.tracks]);

  const leadColor = doc.tracks[0]?.color ?? "#80C241";

  return (
    <div className="panel-section">
      {/* Live Utasen Signage Board Preview */}
      <div className="utasen-signage-card" style={{ borderColor: leadColor }}>
        <div className="signage-header">
          <div>
            <div className="signage-title-jp">発車メロディ</div>
            <div className="signage-title-en">Utasen Departure Board</div>
          </div>
          <span
            className="mono"
            style={{
              fontSize: 11,
              fontWeight: 700,
              padding: "3px 7px",
              borderRadius: 5,
              background: "#fff",
              color: "#15171a",
              border: `2.5px solid ${leadColor}`,
            }}
          >
            {doc.stationCode || "UT-01"}
          </span>
        </div>

        {/* Animated 5-line Staff matching utasen-signage.dc.html */}
        <svg
          width="100%"
          height="64"
          viewBox="0 0 280 64"
          aria-label="Departure melody staff preview"
        >
          {[12, 22, 32, 42, 52].map((y) => (
            <line
              key={y}
              x1="4"
              y1={y}
              x2="276"
              y2={y}
              stroke="rgba(255,255,255,0.45)"
              strokeWidth="1.2"
            />
          ))}
          {staffNotes.map((note, idx) => {
            const x = 16 + (note.startBeat / Math.max(1, beats)) * 248;
            // Map MIDI 60..84 onto staff height
            const norm = Math.max(0, Math.min(1, (note.midi - 58) / 26));
            const y = 54 - norm * 42;
            const active =
              isPlaying &&
              playheadBeat >= note.startBeat &&
              playheadBeat <= note.startBeat + Math.max(0.4, note.durationBeats);
            const fill = active ? "#FFD400" : STAFF_COLORS[idx % STAFF_COLORS.length];
            return (
              <g key={note.id}>
                <ellipse
                  cx={x}
                  cy={y}
                  rx={active ? 6.5 : 5}
                  ry={active ? 5 : 3.8}
                  fill={fill}
                />
                <line
                  x1={x + 4.5}
                  y1={y}
                  x2={x + 4.5}
                  y2={Math.max(4, y - 20)}
                  stroke={active ? "#FFD400" : "#fff"}
                  strokeWidth={active ? 2 : 1.3}
                />
              </g>
            );
          })}
          {isPlaying && (
            <line
              x1={16 + (progressPct / 100) * 248}
              y1="4"
              x2={16 + (progressPct / 100) * 248}
              y2="60"
              stroke="#FFD400"
              strokeWidth="1.6"
              strokeDasharray="3 2"
            />
          )}
        </svg>

        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            fontSize: 12,
          }}
        >
          <span
            className="jp"
            style={{
              fontWeight: 700,
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
              maxWidth: 185,
            }}
          >
            {doc.title}
          </span>
          <span className="mono" style={{ fontSize: 11, color: "#ffd400" }}>
            {currentSec.toFixed(1)}s / {totalSec.toFixed(1)}s
          </span>
        </div>

        <div className="signage-footer-bar">
          <div
            className="signage-footer-progress"
            style={{ width: `${progressPct}%`, background: leadColor }}
          />
        </div>
      </div>

      {/* Live Jingle Fit & Musical Quality Check */}
      <div style={{ marginTop: 12 }}>
        <div className="panel-header" style={{ marginBottom: 6 }}>
          <span className="panel-title">Jingle Fit Check · 音質・適合度</span>
          <span
            className={`status-chip ${quality.verdict === "ready" ? "sampled" : quality.verdict === "tune" ? "loading" : ""}`}
          >
            {quality.verdict.toUpperCase()}
          </span>
        </div>

        <div className="quality-score-banner">
          <div>
            <div style={{ fontSize: 11, color: "#8e98a6" }}>Station Readiness Score</div>
            <div style={{ fontSize: 11.5, color: "#cfd6df" }}>
              {quality.noteCount} notes · {quality.durationSeconds.toFixed(1)}s
            </div>
          </div>
          <div
            className="quality-score-num"
            style={{
              color:
                quality.overallScore >= 82
                  ? "#80C241"
                  : quality.overallScore >= 60
                    ? "#FFD400"
                    : "#E0464F",
            }}
          >
            {quality.overallScore}
            <span style={{ fontSize: 12, color: "#76808f" }}>/100</span>
          </div>
        </div>

        <div>
          {quality.metrics.map((m) => (
            <div key={m.id} className="metric-row">
              <div className="metric-head">
                <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                  {m.status === "pass" ? (
                    <CheckCircle2 size={13} color="#80C241" />
                  ) : m.status === "warn" ? (
                    <AlertTriangle size={13} color="#F15A22" />
                  ) : (
                    <Info size={13} color="#00A7E3" />
                  )}
                  {m.label}
                </span>
                <span className="mono" style={{ fontSize: 11, color: "#b5beca" }}>
                  {m.score}
                </span>
              </div>
              <div className="metric-detail">{m.detail}</div>
            </div>
          ))}
        </div>

        {quality.suggestions.length > 0 && (
          <div
            style={{
              marginTop: 8,
              padding: "7px 9px",
              borderRadius: 6,
              background: "rgba(255, 212, 0, 0.08)",
              border: "1px solid rgba(255, 212, 0, 0.25)",
              fontSize: 11,
              color: "#f2df8a",
              lineHeight: 1.4,
            }}
          >
            {quality.suggestions[0]}
          </div>
        )}
      </div>
    </div>
  );
};
