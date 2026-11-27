import type { OpenCodeClient } from "@opencode/client"

/** This is an enduring conversation, not the transient walkthrough generator. */
export async function sendFeedback(
  client: Pick<OpenCodeClient, "session">,
  input: { sessionID?: string; directory: string; text: string; model?: { providerID: string; id: string; variant?: string } },
): Promise<string> {
  const sessionID = input.sessionID ?? (await client.session.create({
    location: { directory: input.directory }, title: "Guided Review · Kommentare", model: input.model,
    metadata: { origin: "guided-review" },
    permissions: [{ action: "*", resource: "*", effect: "deny" }],
  })).id
  try {
    await client.session.prompt({ sessionID, text: input.text, delivery: "queue" })
  } catch (cause) {
    // Keep a created session: admission may have succeeded despite a transport error.
    throw new Error(`Übergabe an Session ${sessionID} fehlgeschlagen. Vor erneutem Senden den Chat prüfen (möglicherweise bereits angekommen). ${cause instanceof Error ? cause.message : String(cause)}`)
  }
  return sessionID
}
