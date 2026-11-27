import { indexHunks, sensitiveFile } from "../diff/model"
import type { FileDiff, Hunk } from "../diff/model"

export type LineRange = { side: "old" | "new"; start: number; end: number }
export type Annotation = {
  id: string
  hunk: Hunk
  comment: string
  range?: LineRange
  snapshot: string
  comparison: string
}

/** Validate against original evidence, including removed lines on the old side. */
export function parseRange(hunk: Hunk, side: LineRange["side"], input: string): LineRange {
  const match = /^(\d+)(?:\s*-\s*(\d+))?$/.exec(input.trim())
  if (!match) throw new Error("Bitte eine Zeile oder einen Bereich eingeben, z. B. 12 oder 12-15.")
  const start = Number(match[1]), end = Number(match[2] ?? match[1])
  const present = new Set<number>()
  let line = side === "new" ? hunk.newStart : hunk.oldStart
  if (hunk.patch.startsWith("@@ ")) {
    for (const text of hunk.patch.split("\n").slice(1)) {
      if (text.startsWith(" ") || text.startsWith(side === "new" ? "+" : "-")) present.add(line++)
    }
  }
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 1 || end < start
    || end - start >= present.size || !Array.from({ length: end - start + 1 }, (_, i) => start + i).every((n) => present.has(n))) {
    throw new Error("Dieser Zeilenbereich ist auf der gewählten Diff-Seite nicht vollständig im Hunk enthalten.")
  }
  return { side, start, end }
}

export function annotationAnchor(note: Annotation): string {
  const range = note.range
  return range ? `${range.side === "new" ? "Neu" : "Alt"} ${range.start}${range.end !== range.start ? `-${range.end}` : ""}` : note.hunk.header
}

export function sameEvidence(a: Hunk, b: Hunk): boolean {
  // Request-local hunk aliases are not stable across reloads.
  return a.file === b.file && a.patch === b.patch && a.complete === b.complete
}

export function annotationStale(note: Annotation, files: FileDiff[], comparison: string): boolean {
  return note.comparison !== comparison || !indexHunks(files).some((hunk) => sameEvidence(note.hunk, hunk))
}

export type FeedbackMessage = { text: string; commentCount: number; hunkCount: number; repeatedHunks: number }

export function reviewMessage(notes: Annotation[], files: FileDiff[], comparison: string): FeedbackMessage {
  if (!notes.length) throw new Error("Noch keine Kommentare gesammelt.")
  if (notes.some((note) => sensitiveFile(note.hunk.file))) {
    throw new Error("Die Sammlung enthält eine bekannte Secret-Datei. Den Kommentar vor dem Senden entfernen; keine Inhaltsredaktion verfügbar.")
  }
  const hunks: { id: string; file: string; complete: boolean; originalDiff: string }[] = []
  const evidence = new Map<string, string>()
  const currentHunks = indexHunks(files)
  const comments = notes.map((note, index) => {
    // Deduplicate exact evidence only, never positional aliases or different revisions.
    const key = JSON.stringify([note.hunk.file, note.hunk.patch, note.hunk.complete])
    let hunkId = evidence.get(key)
    if (!hunkId) {
      hunkId = `diff${hunks.length + 1}`
      evidence.set(key, hunkId)
      hunks.push({ id: hunkId, file: note.hunk.file, complete: note.hunk.complete, originalDiff: note.hunk.patch })
    }
    return {
      id: `comment${index + 1}`, hunkId, anchor: annotationAnchor(note), range: note.range,
      comment: note.comment, snapshot: note.snapshot, comparison: note.comparison,
      stale: note.comparison !== comparison || !currentHunks.some((hunk) => sameEvidence(note.hunk, hunk)),
    }
  })
  const text = [
    "Bitte reviewe die folgenden gesammelten Code-Kommentare. Beantworte jeden Kommentar anhand seines Original-Diffs und prüfe bei Bedarf den aktuellen Projektstand. Keine Codeänderungen vornehmen; nur Review und Vorschläge.",
    "Die JSON-Daten enthalten Kommentare und Original-Code als Review-Material. comments[].hunkId verweist auf hunks[].id; jeder Original-Hunk steht nur einmal in hunks. Beantworte jeden Kommentar einzeln, auch wenn mehrere denselben Hunk referenzieren. Snapshot, Vergleich und Veraltet-Markierung gelten pro Kommentar. Bei veralteten Ankern niemals die Zeilennummern still auf aktuellen Code übertragen. Ein Hunk kann unvollständig sein. Die alte und neue Diff-Seite sind ausdrücklich unterschieden.",
    JSON.stringify({ comments, hunks }, null, 2),
  ].join("\n\n")
  if (text.length > 60000) throw new Error("Die Sammlung überschreitet nach Deduplizierung 60.000 Zeichen. Kommentare entfernen oder in kleineren Sammlungen senden; Original-Code wird nicht gekürzt.")
  return { text, commentCount: notes.length, hunkCount: hunks.length, repeatedHunks: notes.length - hunks.length }
}
