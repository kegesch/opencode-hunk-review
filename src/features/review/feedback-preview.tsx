import { usePlugin } from "@opencode/plugin/tui"
import type { ScrollBoxRenderable } from "@opentui/core"
import { reviewColors } from "../../shared/ui/appearance"
import { displayText } from "../../shared/text"
import { onCleanup } from "solid-js"
import type { FeedbackMessage } from "./annotations"

export function FeedbackPreview(props: { feedback: FeedbackMessage; target: string; model: string; send: () => void; cancel: () => void }) {
  const ctx = usePlugin()
  const colors = () => reviewColors(ctx.theme)
  let scroll: ScrollBoxRenderable | undefined
  const popMode = ctx.keymap.mode.push("guided-review.preview")
  onCleanup(popMode)
  ctx.keymap.layer(() => ({ mode: "guided-review.preview", priority: 100, commands: [
    { id: "guided-review.preview.send", bind: "enter", run: props.send },
    { id: "guided-review.preview.cancel", bind: "escape", run: props.cancel },
    { id: "guided-review.preview.down", bind: "down", run: () => scroll?.scrollBy(3) },
    { id: "guided-review.preview.up", bind: "up", run: () => scroll?.scrollBy(-3) },
    { id: "guided-review.preview.page-down", bind: "pagedown", run: () => scroll?.scrollBy(1, "viewport") },
    { id: "guided-review.preview.page-up", bind: "pageup", run: () => scroll?.scrollBy(-1, "viewport") },
  ] }))
  return <box flexDirection="column" height={30} maxHeight="90%" padding={1}>
    <text fg={colors().accent} flexShrink={0}><b>Review senden · {props.target}</b></text>
    <text fg={colors().muted} flexShrink={0} content={`Modell: ${displayText(props.model)}`} />
    <text fg={colors().muted} flexShrink={0} content={`${props.feedback.commentCount} Kommentare · ${props.feedback.hunkCount} ${props.feedback.hunkCount === 1 ? "Original-Hunk" : "Original-Hunks"} · ${props.feedback.text.length.toLocaleString("de-DE")} / 60.000 Zeichen · ${props.feedback.repeatedHunks} doppelte Hunk-Übertragungen vermieden`} />
    <text fg={colors().warning} flexShrink={0}>Wird als Chat-Nachricht gespeichert und an den Session-Provider gesendet. Kann Modellkosten verursachen.</text>
    <text fg={colors().warning} flexShrink={0}>Secrets in normalen Dateien werden nicht erkannt. Aktueller Chat: vorhandene Historie, Agent und Berechtigungen bleiben aktiv. Neue Session: keine Historie, Tools gesperrt.</text>
    <scrollbox ref={(value) => { scroll = value }} flexGrow={1} minHeight={0} scrollX={false}>
      <text fg={colors().text} content={displayText(props.feedback.text)} flexShrink={0} />
    </scrollbox>
    <text fg={colors().accent} flexShrink={0} onMouseDown={props.send}>[Enter · Kommentare senden]</text>
    <text fg={colors().muted} flexShrink={0} onMouseDown={props.cancel}>[Esc · Abbrechen]</text>
  </box>
}
