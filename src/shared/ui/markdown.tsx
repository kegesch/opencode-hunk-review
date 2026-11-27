import { usePlugin } from "@opencode/plugin/tui"
import { SyntaxStyle } from "@opentui/core"
import type { ColorInput } from "@opentui/core"
import { useRenderer } from "@opentui/solid"
import { createMemo, onCleanup } from "solid-js"
import { displayText } from "../text"
import { reviewColors } from "./appearance"

/** Own the syntax resource locally; never borrow private host renderers/styles. */
export function ReviewMarkdown(props: { content: string; fg?: ColorInput; bold?: boolean; marginTop?: number }) {
  const ctx = usePlugin()
  const renderer = useRenderer()
  const colors = () => reviewColors(ctx.theme)
  const syntax = createMemo(() => {
    const fg = props.fg ?? colors().text
    const style = SyntaxStyle.fromStyles({
      default: { fg, bold: props.bold },
      "markup.raw": { fg: ctx.theme.syntax?.string ?? colors().accent },
      "markup.strong": { fg, bold: true },
      "markup.italic": { fg, italic: true },
      "markup.heading": { fg, bold: true },
      "markup.list": { fg },
      "markup.link": { fg: colors().accent, underline: true },
      conceal: { fg: colors().muted },
    }, renderer.nativeScene)
    onCleanup(() => { void renderer.idle().then(() => style.destroy()) })
    return style
  })
  // Streaming mode supplies an immediate styled preview while the Markdown
  // grammar loads, and reconciles the provisional reports arriving in batches.
  return <markdown content={displayText(props.content)} syntaxStyle={syntax()} fg={props.fg ?? colors().text}
    conceal streaming maxWidth={100} width="100%" flexShrink={0} marginTop={props.marginTop} />
}
