import { packRecords, parseReport, walkthroughPrompt } from "./analysis"
import type { preparePrompt } from "./analysis"
import type { Hunk } from "../diff/model"
import type { Report, WalkthroughStep } from "./model"

type Prepared = ReturnType<typeof preparePrompt>
type Generate = (prompt: string) => Promise<{ text: string }>
export type WalkthroughResult = { report: Report; requests: number; combined: boolean }

function notes(reports: readonly Report[]) {
  return reports.flatMap((report) => report.steps.map((step) => ({
    title: step.title, prose: step.prose, importance: step.importance,
    hunks: step.hunks.map((hunk) => hunk.id), observations: step.observations,
  })))
}

/** Fallback retains every partial explanation. Overlapping anchors (e.g. pieces
 * of one large hunk) are joined rather than silently dropping later analyses.
 */
export function combineReports(
  reports: readonly Report[],
  introduction = "Mehrteilige Analyse: Eine gemeinsame KI-Zusammenführung war nicht möglich. Die Teilanalysen bleiben vollständig lesbar.\n",
): Report {
  const groups: WalkthroughStep[][] = []
  for (const step of reports.flatMap((report) => report.steps)) {
    const ids = new Set(step.hunks.map((hunk) => hunk.id))
    const matches = groups.filter((group) => group.some((entry) => entry.hunks.some((hunk) => ids.has(hunk.id))))
    if (!matches.length) { groups.push([step]); continue }
    const target = matches[0]
    target.push(step)
    for (const group of matches.slice(1)) {
      target.push(...group)
      groups.splice(groups.indexOf(group), 1)
    }
  }
  return {
    overview: introduction
      + [...new Set(reports.map((report) => report.overview))].join("\n"),
    steps: groups.map((group, index) => ({
      id: `step-${index + 1}`,
      title: [...new Set(group.map((step) => step.title))].join(" · "),
      prose: [...new Set(group.map((step) => step.prose))].join("\n\n"),
      importance: group.some((step) => step.importance === "critical") ? "critical" : "normal",
      observations: [...new Map(group.flatMap((step) => step.observations).map((entry) => [`${entry.kind}:${entry.note}`, entry])).values()],
      hunks: [...new Map(group.flatMap((step) => step.hunks).map((hunk) => [hunk.id, hunk])).values()],
    })),
  }
}

/** Sequential calls keep provider rate limits/cost predictable. Each request
 * has its own isolated session, so previous prompts cannot grow its context.
 */
export async function generateWalkthrough(
  prepared: Prepared,
  generate: Generate,
  signal: AbortSignal,
  progress: (message: string) => void = () => {},
  publish: (report: Report) => void = () => {},
): Promise<WalkthroughResult> {
  const reports: Report[] = []
  let requests = 0
  for (const [index, batch] of prepared.batches.entries()) {
    signal.throwIfAborted()
    progress(`Code-Analyse ${index + 1}/${prepared.batches.length}`)
    requests++
    const response = await generate(batch.prompt)
    signal.throwIfAborted()
    reports.push(parseReport(response.text, prepared.included, batch.hunks))
    // Publish only validated analyses, retaining earlier explanations and anchors.
    // Keep this reading path visible throughout synthesis; replace it only at completion.
    publish(reports.length === 1 ? reports[0] : combineReports(reports, ""))
  }
  if (!reports.length) throw new Error("Keine Code-Stellen für die Generierung vorhanden.")
  if (reports.length === 1) return { report: reports[0], requests, combined: true }

  let current = reports
  // Hierarchical synthesis bounds every request even when the notes themselves
  // no longer fit in one call. Preserve the original analyses on synthesis failure.
  try {
    for (let level = 1; level <= 3; level++) {
      signal.throwIfAborted()
      const groups = packRecords(notes(current), prepared.digestBudget)
      const next: Report[] = []
      for (const [index, group] of groups.entries()) {
        signal.throwIfAborted()
        progress(`Lesepfad zusammenführen · Ebene ${level} · ${index + 1}/${groups.length}`)
        const ids = new Set(group.flatMap((entry) => entry.hunks))
        const evidence: Hunk[] = prepared.hunks.filter((hunk) => ids.has(hunk.id))
        const prompt = walkthroughPrompt(JSON.stringify(group), prepared.language, ids.size, true)
        if (prompt.length > prepared.budget) throw new Error("Zusammenführung überschreitet das Request-Budget.")
        requests++
        const response = await generate(prompt)
        signal.throwIfAborted()
        const report = parseReport(response.text, prepared.included, evidence)
        // Synthesis may regroup, but must not erase already explained code.
        const kept = new Set(report.steps.flatMap((step) => step.hunks.map((hunk) => hunk.id)))
        if ([...ids].some((id) => !kept.has(id))) throw new Error("Zusammenführung hat Code-Anker ausgelassen.")
        next.push(report)
      }
      if (next.length === 1) return { report: next[0], requests, combined: true }
      current = next
    }
  } catch (cause) {
    if (signal.aborted) signal.throwIfAborted()
    progress(`Zusammenführung nicht verfügbar: ${cause instanceof Error ? cause.message : String(cause)}`)
  }
  return { report: combineReports(reports), requests, combined: false }
}
