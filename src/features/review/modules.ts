import type { FileDiff } from "../diff/model"

export type TouchedModule = {
  path: string
  files: FileDiff[]
  children: TouchedModule[]
  count: number
  additions: number
  deletions: number
}

type Directory = { path: string; files: FileDiff[]; children: Map<string, Directory> }

/** Group only the loaded diff; directory names are not claims about project architecture. */
export function touchedModules(files: readonly FileDiff[]): TouchedModule[] {
  const root: Directory = { path: "", files: [], children: new Map() }
  for (const file of files) {
    const parts = file.file.split("/")
    parts.pop()
    let directory = root
    for (const part of parts) {
      let child = directory.children.get(part)
      if (!child) {
        child = { path: directory.path ? `${directory.path}/${part}` : part, files: [], children: new Map() }
        directory.children.set(part, child)
      }
      directory = child
    }
    directory.files.push(file)
  }

  const collect = (directory: Directory): FileDiff[] => [
    ...directory.files, ...[...directory.children.values()].flatMap(collect),
  ]
  function build(input: Directory): TouchedModule {
    let directory = input
    // Collapse paths with no files or branching, even when only one file changed.
    while (!directory.files.length && directory.children.size === 1) directory = [...directory.children.values()][0]
    const local = [...directory.files]
    const children: TouchedModule[] = []
    for (const child of directory.children.values()) {
      const descendants = collect(child)
      if (descendants.length >= 2) children.push(build(child))
      else local.push(...descendants)
    }
    local.sort((a, b) => a.file.localeCompare(b.file))
    children.sort((a, b) => a.path.localeCompare(b.path))
    const all = collect(directory)
    return { path: directory.path, files: local, children, count: all.length,
      additions: all.reduce((sum, file) => sum + file.additions, 0),
      deletions: all.reduce((sum, file) => sum + file.deletions, 0) }
  }
  const modules = [...root.children.values()].map(build).sort((a, b) => a.path.localeCompare(b.path))
  if (root.files.length) modules.unshift({ path: "", files: [...root.files].sort((a, b) => a.file.localeCompare(b.file)),
    children: [], count: root.files.length, additions: root.files.reduce((sum, file) => sum + file.additions, 0),
    deletions: root.files.reduce((sum, file) => sum + file.deletions, 0) })
  return modules
}
