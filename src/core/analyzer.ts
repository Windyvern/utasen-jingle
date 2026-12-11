import {
  isPitchInScale,
  jingleDurationSeconds,
  NOTE_NAMES,
  totalBeats,
  type JingleDocument,
  type JingleQualityReport,
  type QualityMetric,
} from "./schema";

/**
 * Evaluates a composed or generated jingle against Japanese departure-melody (発車メロディ)
 * craft heuristics. Serves both as a live composer guide in v0.1 and as the foundational
 * quality gate interface for future automated song-to-jingle generation (v0.3+).
 */
export function evaluateJingleQuality(doc: JingleDocument): JingleQualityReport {
  const durationSeconds = jingleDurationSeconds(doc);
  const allNotes = doc.notes;
  const noteCount = allNotes.length;

  if (noteCount === 0) {
    return {
      overallScore: 0,
      verdict: "draft",
      durationSeconds,
      noteCount: 0,
      metrics: [
        {
          id: "duration",
          label: "Platform Window",
          score: 100,
          status: "info",
          detail: `${durationSeconds.toFixed(1)}s grid ready (ideal 5–12s).`,
        },
      ],
      suggestions: ["Place notes on the piano roll or load a Utasen starter template."],
    };
  }

  const metrics: QualityMetric[] = [];
  const suggestions: string[] = [];

  // 1. Duration Window (ideal Japanese departure jingle: 5.0s – 12.0s)
  let durationScore = 100;
  let durationDetail = `${durationSeconds.toFixed(1)}s — ideal Utasen boarding window (5–12s).`;
  let durationStatus: QualityMetric["status"] = "pass";
  if (durationSeconds < 3.5) {
    durationScore = 50;
    durationStatus = "warn";
    durationDetail = `${durationSeconds.toFixed(1)}s — very short; feels more like a door beep than a departure melody.`;
    suggestions.push("Extend length to 3–4 bars (5–12s) for a full station melody feel.");
  } else if (durationSeconds < 5.0) {
    durationScore = 80;
    durationStatus = "info";
    durationDetail = `${durationSeconds.toFixed(1)}s — compact arrival chime length.`;
  } else if (durationSeconds > 14.0) {
    durationScore = 55;
    durationStatus = "warn";
    durationDetail = `${durationSeconds.toFixed(1)}s — longer than a typical departure jingle.`;
    suggestions.push("Trim to 4 bars or raise BPM so transitions stay snappy before singing.");
  } else if (durationSeconds > 12.0) {
    durationScore = 82;
    durationStatus = "info";
    durationDetail = `${durationSeconds.toFixed(1)}s — slightly long; works best for grand ballad intros.`;
  }
  metrics.push({
    id: "duration",
    label: "Platform Window",
    score: durationScore,
    status: durationStatus,
    detail: durationDetail,
  });

  // Lead track (or highest-pitched active track) for melodic contour & cadence
  const leadTrack = doc.tracks.find((t) => t.role === "lead") ?? doc.tracks[0];
  const leadNotes = allNotes
    .filter((n) => n.trackId === leadTrack?.id)
    .sort((a, b) => a.startBeat - b.startBeat || b.midi - a.midi);
  const melodySeries = leadNotes.length > 0 ? leadNotes : [...allNotes].sort((a, b) => a.startBeat - b.startBeat);

  // 2. Cadence Resolution (last note relative to keyRoot: tonic=0, fifth=7, major/minor third=3/4)
  const lastNote = melodySeries[melodySeries.length - 1];
  const lastInterval = (((lastNote.midi - doc.keyRoot) % 12) + 12) % 12;
  let cadenceScore = 72;
  let cadenceStatus: QualityMetric["status"] = "info";
  let cadenceDetail = `Ends on ${NOTE_NAMES[lastNote.midi % 12]} (open ending).`;

  if (lastInterval === 0) {
    cadenceScore = 100;
    cadenceStatus = "pass";
    cadenceDetail = `Resolves cleanly on tonic ${NOTE_NAMES[doc.keyRoot]} — classic resolved station cadence.`;
  } else if (lastInterval === 7 || lastInterval === 4 || lastInterval === 3) {
    cadenceScore = 90;
    cadenceStatus = "pass";
    cadenceDetail = `Ends on chord tone (${NOTE_NAMES[lastNote.midi % 12]}) — bright uplifting transit cadence.`;
  } else {
    cadenceScore = 58;
    cadenceStatus = "warn";
    cadenceDetail = `Ends on non-chord tone ${NOTE_NAMES[lastNote.midi % 12]} relative to ${NOTE_NAMES[doc.keyRoot]}.`;
    suggestions.push(
      `Consider resolving the final note on ${NOTE_NAMES[doc.keyRoot]} (tonic) or ${NOTE_NAMES[(doc.keyRoot + 7) % 12]} (fifth).`
    );
  }
  metrics.push({
    id: "cadence",
    label: "Cadence Resolution",
    score: cadenceScore,
    status: cadenceStatus,
    detail: cadenceDetail,
  });

  // 3. Scale & Harmonic Consonance
  const inScaleCount = allNotes.filter((n) =>
    isPitchInScale(n.midi, doc.keyRoot, doc.scale)
  ).length;
  const inScaleRatio = inScaleCount / noteCount;

  // Check harsh simultaneous semitone/tritone clashes on exact same beat
  const byBeat = new Map<number, number[]>();
  for (const n of allNotes) {
    const key = Math.round(n.startBeat * 8);
    const list = byBeat.get(key) ?? [];
    list.push(n.midi);
    byBeat.set(key, list);
  }
  let clashCount = 0;
  for (const pitches of byBeat.values()) {
    for (let i = 0; i < pitches.length; i++) {
      for (let j = i + 1; j < pitches.length; j++) {
        const diff = Math.abs(pitches[i] - pitches[j]) % 12;
        if (diff === 1 || diff === 11) clashCount++;
      }
    }
  }

  const harmonyScore = Math.max(
    30,
    Math.min(100, Math.round(inScaleRatio * 100 - clashCount * 14))
  );
  const harmonyStatus: QualityMetric["status"] =
    harmonyScore >= 85 ? "pass" : harmonyScore >= 65 ? "info" : "warn";
  const harmonyDetail =
    clashCount > 0
      ? `${Math.round(inScaleRatio * 100)}% in-key, ${clashCount} minor-second clash${clashCount > 1 ? "es" : ""} detected.`
      : `${Math.round(inScaleRatio * 100)}% in-key with clean harmonic voicing.`;
  if (clashCount > 0) {
    suggestions.push("Check overlapping notes separated by 1 semitone — they can sound muddy on PA speakers.");
  }
  metrics.push({
    id: "harmony",
    label: "Harmonic Clarity",
    score: harmonyScore,
    status: harmonyStatus,
    detail: harmonyDetail,
  });

  // 4. Melodic Contour & Register (bright transit bell register C4-C6 = MIDI 60-84)
  let leapPenalty = 0;
  for (let i = 1; i < melodySeries.length; i++) {
    const jump = Math.abs(melodySeries[i].midi - melodySeries[i - 1].midi);
    if (jump > 12) leapPenalty += 12;
    else if (jump > 9) leapPenalty += 4;
  }
  const avgLeadMidi =
    melodySeries.reduce((acc, n) => acc + n.midi, 0) / melodySeries.length;
  const registerPenalty = avgLeadMidi < 57 || avgLeadMidi > 86 ? 18 : 0;
  const contourScore = Math.max(35, Math.min(100, 100 - leapPenalty - registerPenalty));
  const contourStatus: QualityMetric["status"] =
    contourScore >= 80 ? "pass" : contourScore >= 62 ? "info" : "warn";
  const contourDetail =
    registerPenalty > 0
      ? `Average lead pitch (${NOTE_NAMES[Math.round(avgLeadMidi) % 12]}${Math.floor(avgLeadMidi / 12) - 1}) sits outside the crisp C4–C6 station chime sweet spot.`
      : `Singable contour inside the clear station chime register.`;
  if (registerPenalty > 0) {
    suggestions.push("Transpose the lead melody toward C4–C6 so it cuts cleanly through room noise.");
  }
  metrics.push({
    id: "contour",
    label: "Chime Register & Flow",
    score: contourScore,
    status: contourStatus,
    detail: contourDetail,
  });

  // 5. Rhythmic Density (ideal 1.4 – 4.5 lead notes/sec)
  const leadRate = melodySeries.length / Math.max(1, durationSeconds);
  let densityScore = 100;
  let densityStatus: QualityMetric["status"] = "pass";
  let densityDetail = `${leadRate.toFixed(1)} notes/sec — balanced memorable motif density.`;
  if (leadRate < 0.8) {
    densityScore = 65;
    densityStatus = "info";
    densityDetail = `${leadRate.toFixed(1)} notes/sec — very sparse (ambient chime feel).`;
  } else if (leadRate > 5.8) {
    densityScore = 60;
    densityStatus = "warn";
    densityDetail = `${leadRate.toFixed(1)} notes/sec — busy lead line may blur in reverberant spaces.`;
    suggestions.push("Simplify rapid 16th-note runs so the motif reads clearly like a station chime.");
  }
  const beatsSpan = totalBeats(doc);
  const lastEndBeat = Math.max(...allNotes.map((n) => n.startBeat + n.durationBeats));
  if (lastEndBeat < beatsSpan * 0.45) {
    densityScore = Math.min(densityScore, 70);
    suggestions.push("Your motif fills less than half the grid — shorten Length (bars) to remove dead air.");
  }
  metrics.push({
    id: "density",
    label: "Motif Density",
    score: densityScore,
    status: densityStatus,
    detail: densityDetail,
  });

  const overallScore = Math.round(
    metrics.reduce((acc, m) => acc + m.score, 0) / metrics.length
  );
  const verdict: JingleQualityReport["verdict"] =
    overallScore >= 82 ? "ready" : overallScore >= 60 ? "tune" : "draft";

  return {
    overallScore,
    verdict,
    durationSeconds,
    noteCount,
    metrics,
    suggestions,
  };
}
