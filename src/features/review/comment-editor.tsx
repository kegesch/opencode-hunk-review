import { usePlugin } from "@opencode/plugin/tui"
import type { TextareaRenderable } from "@opentui/core"
import { onCleanup, onMount, untrack } from "solid-js"
import { annotationAnchor } from "./annotations"
import type { Annotation } from "./annotations"
import { displayText } from "../../shared/text"
import { reviewColors } from "../../shared/ui/appearance"

export type CommentEditorProps = {
  annotation: Annotation
  save: (comment: string) => void
  cancel: () => void
  value?: string
  change?: (comment: string) => void
}

/** A distinct input mode keeps review and host shortcuts out of typed comments. */
export function CommentEditor(props: CommentEditorProps) {
  const ctx = usePlugin()
  const colors = () => reviewColors(ctx.theme)
  let input: TextareaRenderable | undefined
  const focus = () => queueMicrotask(() => { if (input && !input.isDestroyed) input.focus() })
  const save = () => { const text = input?.plainText.trim(); if (text) props.save(text) }
  const popMode = ctx.keymap.mode.push("guided-review.comment")
  onCleanup(popMode)
  // Mouse dispatch may focus the enclosing scrollbox after mounting this input.
  // Acquire input focus only after that dispatch has finished.
  onMount(focus)
  ctx.keymap.layer(() => ({ mode: "guided-review.comment", priority: 100, commands: [
    { id: "guided-review.comment.save", bind: "ctrl+enter", run: save },
    { id: "guided-review.comment.cancel", bind: "escape", run: props.cancel },
  ] }))
  return <box flexDirection="column" flexShrink={0} marginTop={1} padding={1}
    border borderStyle="rounded" borderColor={colors().accent} backgroundColor={colors().inset}
    onMouseDown={(event) => { event.stopPropagation(); focus() }} onMouseUp={(event) => event.stopPropagation()}>
    <text flexShrink={0} fg={colors().accent} content={displayText(`Kommentar · ${props.annotation.hunk.file} · ${annotationAnchor(props.annotation)}`)} />
    <textarea id="review-comment-input" ref={(value) => { input = value }} focused height={4} width="100%"
      initialValue={untrack(() => props.value ?? props.annotation.comment)} placeholder="Was soll der Agent hier prüfen?"
      textColor={colors().text} backgroundColor={colors().background} focusedBackgroundColor={colors().background}
      wrapMode="word" keyBindings={[{ name: "return", ctrl: true, action: "submit" }]} onSubmit={save}
      onContentChange={() => props.change?.(input?.plainText ?? "")}
      onKeyDown={(event) => {
        if (event.name === "escape") { event.preventDefault(); event.stopPropagation(); props.cancel() }
      }} />
    <box flexDirection="row" flexShrink={0} gap={2}>
      <text fg={colors().accent} onMouseDown={save}>[Speichern · Ctrl+Enter]</text>
      <text fg={colors().muted} onMouseDown={props.cancel}>[Abbrechen · Esc]</text>
    </box>
    <text flexShrink={0} fg={colors().muted}>Enter: neue Zeile · Speichern sammelt den Kommentar, sendet ihn noch nicht.</text>
  </box>
}
