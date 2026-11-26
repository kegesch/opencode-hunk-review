import type { Hunk } from "../diff/model"

export type Observation = { kind: "decision" | "cost" | "limitation" | "asymmetry" | "unproven"; note: string }
export type WalkthroughStep = {
  id: string
  title: string
  prose: string
  importance: "critical" | "normal" | "context"
  observations: Observation[]
  hunks: Hunk[]
}
export type Report = { overview: string; steps: WalkthroughStep[] }
