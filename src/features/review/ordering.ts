import { category, hunkImpact } from "../diff/model"
import type { FileDiff } from "../diff/model"
import type { Report, WalkthroughStep } from "../walkthrough/model"

export type SortMode = "guided" | "path" | "impact"
const groups = ["Datenmodell", "Konfiguration", "Implementierung", "Tests", "Dokumentation", "Lockfiles"]

/** Keep thematic groups intact. Impact counts their changed lines, not entire shared files. */
export function sortSteps(steps: readonly WalkthroughStep[], mode: SortMode): WalkthroughStep[] {
  if (mode === "guided") return [...steps]
  const path = (step: WalkthroughStep) => step.hunks.map((hunk) => hunk.file).sort((a, b) => a.localeCompare(b))[0] ?? ""
  const impact = (step: WalkthroughStep) => step.hunks.reduce((count, hunk) => count + hunkImpact(hunk), 0)
  return steps.map((step) => ({ ...step, hunks: [...step.hunks].sort((a, b) =>
    (mode === "impact" ? hunkImpact(b) - hunkImpact(a) : 0) || a.file.localeCompare(b.file) || a.newStart - b.newStart),
  })).sort((a, b) => (mode === "impact" ? impact(b) - impact(a) : 0) || path(a).localeCompare(path(b)))
}

export function sortFiles(files: readonly FileDiff[], mode: SortMode, report?: Report): FileDiff[] {
  const rank = new Map<string, number>()
  for (const hunk of report?.steps.flatMap((step) => step.hunks) ?? []) {
    if (!rank.has(hunk.file)) rank.set(hunk.file, rank.size)
  }
  return [...files].sort((a, b) => {
    const path = a.file.localeCompare(b.file)
    if (mode === "path") return path
    if (mode === "impact") return (b.additions + b.deletions) - (a.additions + a.deletions) || path
    if (report) {
      const result = (rank.get(a.file) ?? Number.MAX_SAFE_INTEGER) - (rank.get(b.file) ?? Number.MAX_SAFE_INTEGER)
      if (result) return result
    }
    return groups.indexOf(category(a.file)) - groups.indexOf(category(b.file)) || path
  })
}
