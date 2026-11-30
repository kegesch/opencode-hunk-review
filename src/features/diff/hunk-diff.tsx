import { usePlugin } from "@opencode/plugin/tui"
import { SyntaxStyle, pathToFiletype } from "@opentui/core"
import type { DiffRenderable, StyleDefinitionInput, TreeSitterClient } from "@opentui/core"
import { useRenderer } from "@opentui/solid"
import { createMemo, onCleanup } from "solid-js"
import type { Hunk } from "./model"
import { displayText } from "../../shared/text"
import { reviewColors } from "../../shared/ui/appearance"

declare module "@opentui/solid" {
  interface OpenTUIComponents { diff: typeof DiffRenderable }
}

export const HUNK_DISPLAY_LINES = 800

/** Hide redundant diff bookkeeping in the UI, without changing original evidence. */
export function displayMetadataPatch(hunk: Hunk): string {
  return displayText(hunk.patch).split("\n").filter((line) =>
    !/^(?:diff --git |index |--- |\+\+\+ |(?:new|deleted) file mode 100644$)/.test(line)).join("\n").trim()
}

/** A clipped display remains a valid patch. Only display counts are adjusted;
 * the original hunk, prompt and evidence stay untouched.
 */
export function displayPatch(hunk: Hunk, limit = HUNK_DISPLAY_LINES) {
  const lines = displayText(hunk.patch).split("\n")
  const visible = lines.slice(0, limit)
  if (lines.length > limit) {
    const body = visible.slice(1)
    const oldCount = body.filter((line) => line.startsWith(" ") || line.startsWith("-")).length
    const newCount = body.filter((line) => line.startsWith(" ") || line.startsWith("+")).length
    visible[0] = visible[0].replace(/^@@ -\d+(?:,\d+)? \+\d+(?:,\d+)? @@/,
      `@@ -${hunk.oldStart},${oldCount} +${hunk.newStart},${newCount} @@`)
  }
  return visible.join("\n")
}

// Same scope families as OpenCode's syntax theme, without borrowing private
// host resources or importing its internal viewer components.
function syntaxRules(theme: ReturnType<typeof usePlugin>["theme"]): Record<string, StyleDefinitionInput> {
  const colors = reviewColors(theme)
  const syntax = theme.syntax ?? {}
  const result: Record<string, StyleDefinitionInput> = { default: { fg: colors.text } }
  const add = (scopes: string[], fg: StyleDefinitionInput["fg"], extra: StyleDefinitionInput = {}) => {
    for (const scope of scopes) result[scope] = { fg, ...extra }
  }
  add(["comment", "comment.documentation"], syntax.comment ?? colors.muted, { italic: true })
  add(["string", "symbol", "character"], syntax.string ?? colors.success)
  add(["number", "boolean", "constant", "float"], syntax.number ?? colors.accent)
  add(["keyword", "keyword.import", "keyword.return", "keyword.export", "keyword.conditional", "keyword.repeat"], syntax.keyword ?? colors.accent)
  add(["function", "function.method", "function.call", "constructor"], syntax.function ?? colors.accent)
  add(["type", "type.definition", "class", "module", "namespace"], syntax.type ?? colors.accent)
  add(["variable", "variable.parameter", "variable.member", "property", "parameter", "field"], syntax.variable ?? colors.text)
  add(["operator", "keyword.operator"], syntax.operator ?? colors.text)
  add(["punctuation", "punctuation.bracket", "punctuation.delimiter"], syntax.punctuation ?? colors.muted)
  return result
}

export function HunkDiff(props: { hunk: Hunk; treeSitterClient?: TreeSitterClient }) {
  const ctx = usePlugin()
  const renderer = useRenderer()
  const colors = () => reviewColors(ctx.theme)
  const syntax = createMemo(() => {
    const style = SyntaxStyle.fromStyles(syntaxRules(ctx.theme), renderer.nativeScene)
    onCleanup(() => { void renderer.idle().then(() => style.destroy()) })
    return style
  })
  const patch = createMemo(() => displayPatch(props.hunk))
  const rows = () => Math.max(1, patch().split("\n").length - 1)
  return <diff id={`review-diff-${props.hunk.id}`} diff={patch()} view="unified"
    width="100%" flexShrink={0} minHeight={rows()} wrapMode="char" conceal={false}
    filetype={pathToFiletype(props.hunk.file)} syntaxStyle={syntax()} showLineNumbers
    treeSitterClient={props.treeSitterClient}
    fg={colors().text} addedBg={colors().addedBackground} removedBg={colors().removedBackground}
    contextBg={ctx.theme.diff?.background?.context ?? colors().background}
    addedSignColor={ctx.theme.diff?.highlight?.added ?? colors().added}
    removedSignColor={ctx.theme.diff?.highlight?.removed ?? colors().removed}
    lineNumberFg={ctx.theme.diff?.lineNumber?.text ?? colors().muted}
    lineNumberBg={ctx.theme.diff?.background?.context ?? colors().background}
    addedLineNumberBg={ctx.theme.diff?.lineNumber?.background?.added ?? colors().addedBackground}
    removedLineNumberBg={ctx.theme.diff?.lineNumber?.background?.removed ?? colors().removedBackground}
    gutter={{ minDigits: String(Math.max(props.hunk.oldStart, props.hunk.newStart) + rows()).length }} />
}
