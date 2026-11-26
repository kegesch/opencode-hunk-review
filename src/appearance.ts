import type { Context } from "@opencode/plugin/tui/context"

/** Use the host's semantic colors, so light/dark themes and live theme changes
 * carry through to the review. Fallbacks also support minimal plugin hosts.
 */
export function reviewColors(theme: Context["theme"]) {
  return {
    text: theme.text.base,
    muted: theme.text.muted ?? theme.text.base,
    accent: theme.text.action?.primary?.base ?? "cyan",
    background: theme.background?.base ?? "transparent",
    card: theme.background?.raised?.base ?? "transparent",
    inset: theme.background?.raised?.high ?? "transparent",
    border: theme.border?.base ?? theme.text.muted ?? "gray",
    success: theme.text.feedback?.success?.base ?? "green",
    warning: theme.text.feedback?.warning?.base ?? "yellow",
    error: theme.text.feedback?.error?.base ?? "red",
    info: theme.text.feedback?.info?.base ?? theme.text.base,
    infoBackground: theme.background?.feedback?.info?.base ?? "transparent",
    warningBackground: theme.background?.feedback?.warning?.base ?? "transparent",
    errorBackground: theme.background?.feedback?.error?.base ?? "transparent",
    added: theme.diff?.text?.added ?? "green",
    removed: theme.diff?.text?.removed ?? "red",
    context: theme.diff?.text?.context ?? theme.text.base,
    hunkHeader: theme.diff?.text?.hunkHeader ?? "cyan",
    addedBackground: theme.diff?.background?.added ?? "transparent",
    removedBackground: theme.diff?.background?.removed ?? "transparent",
  }
}
