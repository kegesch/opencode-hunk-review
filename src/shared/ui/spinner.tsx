import { usePlugin } from "@opencode/plugin/tui"
import { TextAttributes } from "@opentui/core"
import { createSignal, onCleanup } from "solid-js"
import { reviewColors } from "./appearance"

const frames = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"]

/** Mounted only while work is running; the timer stops on completion/close. */
export function RunningStatus(props: { label: string; message?: string }) {
  const ctx = usePlugin()
  const [tick, setTick] = createSignal(0)
  const started = Date.now()
  const timer = setInterval(() => setTick((value) => value + 1), 100)
  onCleanup(() => clearInterval(timer))
  const content = () => {
    const elapsed = Math.floor((Date.now() - started) / 1000)
    return `${frames[tick() % frames.length]} ${props.label}${props.message ? ` · ${props.message}` : ""} · ${Math.floor(elapsed / 60)}:${String(elapsed % 60).padStart(2, "0")}`
  }
  return <text id="review-running-status" fg={reviewColors(ctx.theme).accent} attributes={TextAttributes.BOLD} content={content()} />
}
