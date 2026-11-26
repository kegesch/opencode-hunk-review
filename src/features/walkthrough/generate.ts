import type { OpenCodeClient } from "@opencode/client"

type Model = { providerID: string; id: string; variant?: string }

/** Stateless generation uses base/global config, not the review project's providers.
 * An isolated session gives generation the correct project without sending a user's chat.
 */
export async function generateInProject(
  client: Pick<OpenCodeClient, "session">,
  directory: string,
  model: Model,
  prompt: string,
  signal: AbortSignal,
): Promise<{ text: string }> {
  signal.throwIfAborted()
  // Don't cancel creation midway: we need the returned ID to clean up an admitted session.
  const session = await client.session.create({
    location: { directory }, model, title: "Guided Review (temporär)",
    metadata: { origin: "guided-review", temporary: true },
    permissions: [{ action: "*", resource: "*", effect: "deny" }],
  })
  let removal: Promise<void> | undefined
  const cleanup = () => removal ??= client.session.remove({ sessionID: session.id }, { signal: AbortSignal.timeout(15000) })
  const abort = () => { void cleanup().catch(() => {}) }
  signal.addEventListener("abort", abort, { once: true })
  try {
    signal.throwIfAborted()
    const result = await client.session.generate({ sessionID: session.id, prompt }, { signal })
    signal.throwIfAborted()
    return { text: result.text }
  } finally {
    signal.removeEventListener("abort", abort)
    // Fresh cleanup signal: a canceled generation must not cancel deletion too.
    try {
      await cleanup()
    } catch {
      throw new Error(`Temporäre Review-Session ${session.id} konnte nicht gelöscht werden. Bitte in OpenCode entfernen.`)
    }
  }
}
