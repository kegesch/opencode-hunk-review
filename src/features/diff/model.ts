export type FileDiff = {
  file: string
  patch: string
  additions: number
  deletions: number
  status: "added" | "deleted" | "modified"
  more?: true
}
export type Hunk = {
  id: string
  file: string
  patch: string
  header: string
  newStart: number
  oldStart: number
  complete: boolean
}

export function category(path: string): string {
  if (/(^|\/)(bun\.lockb?|package-lock\.json|yarn\.lock|pnpm-lock\.yaml)$/.test(path)) return "Lockfiles"
  if (/(^|\/)(docs?|README[^/]*)(\/|$)|\.(md|mdx|rst)$/.test(path)) return "Dokumentation"
  if (/(^|\/)(__tests__|tests?|spec)(\/|$)|\.(test|spec)\.[^/]+$|Tests?\.cs$/.test(path)) return "Tests"
  if (/(^|\/)(types?|schemas?|models?|entity|entities|domain|migrations?|db|databases?|dal|repository|repositories)(\/|\.)|\.(d\.ts|sql|prisma|edmx)$|(?:Model|Entity|DbContext|Migration|ModelSnapshot|Repository)\.cs$/i.test(path)) return "Datenmodell"
  if (/(^|\/)(\.[^/]+|[^/]*config[^/]*|package\.json|Dockerfile[^/]*)(\/|$)|\.(ya?ml|toml)$/.test(path)) return "Konfiguration"
  return "Implementierung"
}

export function hunkImpact(hunk: Hunk): number {
  const changes = hunkChanges(hunk)
  return changes.additions + changes.deletions
}

export function hunkChanges(hunk: Hunk): { additions: number; deletions: number } {
  const changes = { additions: 0, deletions: 0 }
  if (!hunk.patch.startsWith("@@ ")) return changes
  for (const line of hunk.patch.split("\n").slice(1)) {
    if (line.startsWith("+")) changes.additions++
    if (line.startsWith("-")) changes.deletions++
  }
  return changes
}

/** Conservative defaults; these files remain visible, but are never sent to a model. */
export function sensitiveFile(path: string): boolean {
  return /(^|\/)(\.env(?:\.[^/]*)?|\.npmrc|\.netrc|\.pypirc|credentials(?:\.[^/]*)?|secrets?(?:\.[^/]*)?|id_(rsa|ed25519|ecdsa)(?:\.pub)?)(\/|$)/i.test(path)
    || /\.(pem|key|p12|pfx|keystore)$/i.test(path)
}

export async function fingerprint(files: readonly FileDiff[]): Promise<string> {
  const content = JSON.stringify([...files].sort((a, b) => a.file.localeCompare(b.file)))
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(content))
  return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, "0")).join("")
}

/** Request-local aliases resolve to exact patches. Snapshot changes invalidate reports. */
export function indexHunks(files: readonly FileDiff[]): Hunk[] {
  const hunks: Hunk[] = []
  for (const file of [...files].sort((a, b) => a.file.localeCompare(b.file))) {
    const lines = file.patch.replace(/\r\n/g, "\n").split("\n")
    const starts = lines.flatMap((line, index) => /^@@ -\d+(?:,\d+)? \+\d+(?:,\d+)? @@/.test(line) ? [index] : [])
    if (!starts.length) {
      if (file.patch.trim()) hunks.push({ id: `h${hunks.length + 1}`, file: file.file, patch: file.patch,
        header: "Datei-Metadaten / Binärdiff", oldStart: 0, newStart: 0, complete: !file.more })
      continue
    }
    const metadata = lines.slice(0, starts[0])
    if (metadata.some((line) => /^(?:old mode |new mode |new file mode |deleted file mode |rename (?:from|to) |copy (?:from|to) )/.test(line))) {
      hunks.push({ id: `h${hunks.length + 1}`, file: file.file, patch: metadata.join("\n"),
        header: "Datei-Metadaten", oldStart: 0, newStart: 0, complete: !file.more })
    }
    for (const [i, start] of starts.entries()) {
      const header = lines[start]
      const match = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(header)!
      const body = lines.slice(start + 1, starts[i + 1] ?? lines.length)
      if (body.at(-1) === "") body.pop()
      const oldCount = body.filter((line) => line.startsWith(" ") || line.startsWith("-")).length
      const newCount = body.filter((line) => line.startsWith(" ") || line.startsWith("+")).length
      hunks.push({ id: `h${hunks.length + 1}`, file: file.file, header,
        oldStart: Number(match[1]), newStart: Number(match[3]), patch: [header, ...body].join("\n"),
        complete: oldCount === Number(match[2] ?? 1) && newCount === Number(match[4] ?? 1) })
    }
  }
  return hunks
}

export function generatedFile(path: string): boolean {
  return /(^|\/)(bun\.lockb?|package-lock\.json|yarn\.lock|pnpm-lock\.yaml)$/.test(path)
    || /\.(min\.(js|css)|snap)$/.test(path)
}
