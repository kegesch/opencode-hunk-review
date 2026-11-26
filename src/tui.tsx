import { Plugin } from "@opencode/plugin/tui"
import { Show } from "solid-js"
import { ReviewView } from "./features/review/view"

const PANEL = "guided-review.walkthrough"

export default Plugin.define({
  id: "guided-review",
  setup(ctx) {
    ctx.ui.router.register({ name: "review", render: () => (
      <ReviewView close={() => ctx.ui.router.navigate({ type: "home" })} />
    ) })
    ctx.ui.slot({ append: "session.panel", render: (panel) => (
      <Show when={panel.name === PANEL}><ReviewView panel={panel} /></Show>
    ) })
    ctx.ui.slot({ append: "app", render: () => {
      ctx.keymap.layer(() => ({ mode: "global", commands: [{
        id: "guided-review.open",
        title: "Guided Review öffnen",
        group: "Review",
        palette: true,
        slash: { name: "hunk" },
        run: () => {
          if (!ctx.ui.panel.open(PANEL, { presentation: "fullscreen" })) {
            ctx.ui.router.navigate({ type: "plugin", name: "review" })
          }
        },
      }] }))
      return null
    } })
  },
})
