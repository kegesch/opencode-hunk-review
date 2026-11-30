import { describe, expect, test } from "bun:test"
import { category, fingerprint, generatedFile, hunkChanges, hunkImpact, indexHunks, sensitiveFile } from "../src/features/diff/model"
import type { FileDiff } from "../src/features/diff/model"
import { parseReport, preparePrompt, walkthroughPrompt } from "../src/features/walkthrough/analysis"
import type { WalkthroughStep } from "../src/features/walkthrough/model"
import { sortFiles, sortSteps } from "../src/features/review/ordering"
import { displayText } from "../src/shared/text"

const diff = (file: string, additions = 1, patch = "@@ -1 +1 @@\n-old\n+new"): FileDiff => ({ file, patch, additions, deletions: 1, status: "modified" })
const step = (...hunks: string[]) => ({ title: "Titel", prose: "Änderung", hunks, importance: "normal", observations: [] })

describe("sortFiles", () => {
  const files = [diff("docs/readme.md"), diff("src/auth.test.ts"), diff("src/auth.ts", 20), diff("src/types.ts"), diff("package.json"), diff("bun.lock")]
  test("guided orders contracts before implementation, tests, docs and locks", () => {
    expect(sortFiles(files, "guided").map((file) => file.file)).toEqual(["src/types.ts", "package.json", "src/auth.ts", "src/auth.test.ts", "docs/readme.md", "bun.lock"])
  })
  test("path sorting does not mutate the original", () => {
    expect(sortFiles(files, "path")[0].file).toBe("bun.lock")
    expect(files[0].file).toBe("docs/readme.md")
  })
  test("impact sorts largest first", () => {
    expect(sortFiles(files, "impact")[0].file).toBe("src/auth.ts")
  })
  test("AI order wins, omitted files are retained", () => {
    const report = parseReport(JSON.stringify({ overview: "Review", steps: [step("h4"), step("h6")] }), files)
    const sorted = sortFiles(files, "guided", report)
    expect(sorted.slice(0, 2).map((file) => file.file)).toEqual(["src/auth.test.ts", "src/types.ts"])
    expect(sorted).toHaveLength(files.length)
  })
  test("categories recognize common file layouts", () => {
    expect(category("db/migration.sql")).toBe("Datenmodell")
    expect(category("tests/integration/login.ts")).toBe("Tests")
    expect(category(".github/workflows/ci.yml")).toBe("Konfiguration")
  })
  test("categories recognize .NET test filename suffixes", () => {
    for (const path of ["LoginTest.cs", "LoginTests.cs", "src/Auth/LoginTest.cs", "src/Auth/LoginTests.cs"]) {
      expect(category(path)).toBe("Tests")
    }
    for (const path of ["src/Auth/Login.cs", "src/Auth/TestHelper.cs", "src/Auth/LoginTest.cs.bak", "src/LoginTests.cs/Service.cs"]) {
      expect(category(path)).toBe("Implementierung")
    }
  })
  test("categories recognize model and database layouts regardless of casing", () => {
    for (const path of ["src/Models/Customer.cs", "src/Model/Customer.cs", "src/Entities/Customer.cs",
      "src/Entity/Customer.cs", "src/Schemas/Customer.cs", "src/Types/Customer.cs", "src/Migrations/Initial.cs",
      "src/Migration/Initial.cs", "src/Database/Seed.cs", "src/Databases/Seed.cs", "src/Db/Seed.cs",
      "src/Domain/Customer.cs", "src/domain/Customer.cs", "src/database/Seed.cs", "src/Dal/CustomerAccess.cs",
      "src/DAL/CustomerAccess.cs", "src/dal/CustomerAccess.cs", "src/Repository/Customer.cs", "src/Repositories/Customer.cs",
      "src/models/customer.ts", "db/migration.SQL", "schema.prisma", "Data/Store.edmx"]) {
      expect(category(path)).toBe("Datenmodell")
    }
  })
  test("categories recognize .NET model and database filename suffixes", () => {
    for (const path of ["CustomerModel.cs", "src/CustomerEntity.cs", "Data/AppDbContext.cs",
      "Data/InitialMigration.cs", "Data/AppModelSnapshot.cs", "CustomerRepository.cs", "Data/ICustomerRepository.cs"]) {
      expect(category(path)).toBe("Datenmodell")
    }
    for (const path of ["src/ModelService.cs", "src/DatabaseService.cs", "src/CustomerModel.cs.bak",
      "src/CustomerModel.cs/Service.cs", "src/DomainService.cs", "src/RepositoryFactory.cs",
      "src/CustomerRepository.cs.bak", "src/CustomerRepository.cs/Service.cs"]) {
      expect(category(path)).toBe("Implementierung")
    }
  })
  test("tests and documentation take precedence over model and database categories", () => {
    for (const path of ["src/Models/CustomerTest.cs", "src/Models/CustomerTests.cs", "tests/AppDbContext.cs",
      "src/Models/Customer.test.ts", "src/Domain/CustomerTests.cs", "src/Dal/CustomerRepositoryTest.cs",
      "tests/CustomerRepository.cs"]) {
      expect(category(path)).toBe("Tests")
    }
    expect(category("docs/Database/schema.sql")).toBe("Dokumentation")
    expect(category("src/Models/README.md")).toBe("Dokumentation")
  })
})

test("walkthrough sorting changes group and excerpt order without changing the AI path or evidence", () => {
  const files = [diff("a.ts"), diff("b.ts"), diff("m.ts", 999, "@@ -1 +1,4 @@\n-old\n+1\n+2\n+3\n+4"),
    diff("z.ts", 1, "@@ -1 +1,6 @@\n-old\n+1\n+2\n+3\n+4\n+5\n+6")]
  const hunks = indexHunks(files)
  const make = (title: string, ids: number[]): WalkthroughStep => ({ id: title, title, prose: "Unveränderte Erklärung", importance: "normal",
    observations: [], hunks: ids.map((index) => hunks[index]) })
  const steps = [make("Z", [3]), make("A", [1, 0]), make("M", [2])]
  expect(sortSteps(steps, "guided").map((step) => step.title)).toEqual(["Z", "A", "M"])
  expect(sortSteps(steps, "path").map((step) => step.title)).toEqual(["A", "M", "Z"])
  expect(sortSteps(steps, "impact").map((step) => step.title)).toEqual(["Z", "M", "A"])
  expect(sortSteps(steps, "path")[0].hunks.map((hunk) => hunk.file)).toEqual(["a.ts", "b.ts"])
  expect(steps[1].hunks.map((hunk) => hunk.file)).toEqual(["b.ts", "a.ts"])
  expect(steps.map((step) => step.title)).toEqual(["Z", "A", "M"])
  expect(sortSteps(steps, "impact").flatMap((step) => step.hunks.map((hunk) => hunk.id)).sort()).toEqual(hunks.map((hunk) => hunk.id).sort())
})

test("hunk change counts use original changed lines, not positions or context", () => {
  const patches = [
    "@@ -40,2 +40,3 @@\n context\n-old\n+new\n+++literal addition\n\\ No newline at end of file",
    "@@ -80,2 +81,0 @@\n-first\n-second",
    "@@ -0,0 +1,2 @@\n+first\n+second",
    "@@ -5,3 +5,4 @@\n context\n-old\n+new",
    "old mode 100644\nnew mode 100755",
  ]
  const expected = [{ additions: 2, deletions: 1 }, { additions: 0, deletions: 2 },
    { additions: 2, deletions: 0 }, { additions: 1, deletions: 1 }, { additions: 0, deletions: 0 }]
  for (const [index, patch] of patches.entries()) {
    const hunk = indexHunks([diff("a.ts", 999, patch)])[0]
    expect(hunkChanges(hunk)).toEqual(expected[index])
    expect(hunkImpact(hunk)).toBe(expected[index].additions + expected[index].deletions)
    expect(hunk.patch).toBe(patch)
  }
})

describe("model boundary", () => {
  test("analysis and synthesis request concise Markdown without translating technical names", () => {
    for (const synthesis of [false, true]) {
      const prompt = walkthroughPrompt("[]", "Deutsch", 4, synthesis)
      expect(prompt).toContain("one bullet can be enough")
      expect(prompt).toContain('starting with "- "')
      expect(prompt).toContain("newlines escaped as \\n")
      expect(prompt).toContain("inline code backticks, e.g. `sessionID`")
      expect(prompt).toContain("Write explanatory text in Deutsch")
      expect(prompt).toContain("NEVER translate, localize, or respell code identifiers")
      expect(prompt).toContain("Keep established technical terms in their original form")
      expect(prompt).not.toContain("Plain text only")
      expect(prompt).not.toContain("2–4 sentences")
      expect(prompt).not.toContain("2–4 short Markdown bullets")
    }
  })
  test("analysis and synthesis scale explanations to meaningful changes instead of hunk quotas", () => {
    for (const synthesis of [false, true]) {
      const prompt = walkthroughPrompt("[]", "Deutsch", 100, synthesis)
      expect(prompt).toContain("100 hunks; this is an evidence count, not a step target")
      expect(prompt).toContain("Choose the number of steps by distinct meaningful changes")
      expect(prompt).toContain("Group repeated adaptations to the same change into one step")
      expect(prompt).toContain("Mechanical follow-up changes belong with the change they support")
      expect(prompt).toContain("A simple change needs only one short bullet")
      expect(prompt).toContain("add bullets only for distinct relevant effects or non-obvious connections")
      expect(prompt).toContain("Do not restate the same fact for production code and its tests")
      expect(prompt).toContain("Do not describe unchanged behavior unless it resolves a concrete ambiguity")
      expect(prompt).toContain("Do not inflate a constructor or mock adaptation")
      expect(prompt).not.toContain("Aim for about")
    }
  })
  test("Markdown bullets and exact technical names survive report parsing", () => {
    const overview = "- `sessionID` bleibt unverändert.\n- Cleanup nutzt ein frisches Signal."
    const prose = "- `preparePrompt()` erstellt Batches.\n- `src/auth.ts` bleibt als Code-Anker erhalten."
    const note = "`AbortSignal` gilt nur für die Generierung."
    const report = parseReport(JSON.stringify({ overview, steps: [{ ...step("h1"), prose,
      observations: [{ kind: "limitation", note }] }] }), [diff("src/auth.ts")])
    expect(report.overview).toBe(overview)
    expect(report.steps[0].prose).toBe(prose)
    expect(report.steps[0].observations[0].note).toBe(note)
  })
  test("secret file names are excluded", () => {
    for (const path of [".env", ".env.local", "config/.env.prod", "server.key", "credentials.json", "id_rsa", ".npmrc", "secrets/token.txt"]) expect(sensitiveFile(path)).toBe(true)
    expect(sensitiveFile("src/environment.ts")).toBe(false)
    const prepared = preparePrompt([diff(".env", 1, "SECRET_SENTINEL"), diff("src/auth.ts")])
    expect(prepared.prompt).not.toContain("SECRET_SENTINEL")
    expect(prepared.excluded).toBe(1)
  })
  test("oversized input becomes multiple bounded requests without clipping evidence", () => {
    const patch = "x".repeat(100000)
    const prepared = preparePrompt([diff("a.ts", 1, patch)], "Deutsch", 10000)
    expect(prepared.batches.length).toBeGreaterThan(1)
    expect(prepared.batches.every((batch) => batch.prompt.length <= prepared.budget)).toBe(true)
    const excerpts = prepared.batches.flatMap((batch) => JSON.parse(batch.prompt.split("<diff-data>\n")[1].split("\n</diff-data>")[0]))
    expect(excerpts.map((entry: { patch: string }) => entry.patch).join("")).toBe(patch)
    expect(prepared.splitHunks).toBe(1)
  })
  test("upstream partial patches stay partial", () => {
    expect(preparePrompt([{ ...diff("a.ts"), more: true }]).incomplete).toBe(1)
  })
  test("zero budget refuses nonempty input", () => {
    expect(() => preparePrompt([diff("a.ts")], "Deutsch", 0)).toThrow()
  })
  test("JSON fences work; invented and duplicate anchors are dropped", () => {
    const text = "```json\n" + JSON.stringify({ overview: "Review", steps: [step("h1"), step("h1"), step("h999")] }) + "\n```"
    expect(parseReport(text, [diff("a.ts")]).steps.flatMap((step) => step.hunks.map((hunk) => hunk.file))).toEqual(["a.ts"])
  })
  test("invalid and unrelated model responses are rejected", () => {
    expect(() => parseReport("not json", [])).toThrow()
    expect(() => parseReport('{"overview":"ok","steps":[{"hunks":["h1"]}]}', [])).toThrow()
    expect(() => parseReport(JSON.stringify({ overview: "ok", steps: [step("h999")] }), [diff("a.ts")])).toThrow()
  })
  test("terminal escapes cannot survive rendering", () => {
    expect(displayText("\x1b[31mred\x1b[0m\x00\nline")).toBe("red\nline")
    expect(displayText("\x1b]0;malicious title\x07safe")).toBe("safe")
    const report = parseReport(JSON.stringify({ overview: "\x1b[31mReview", steps: [step("h1")] }), [diff("a.ts")])
    expect(report.overview).toBe("Review")
  })
})

describe("aspect walkthroughs", () => {
  test("one aspect can span multiple files, with only original code", () => {
    const files = [diff("api.ts"), diff("api.test.ts")]
    const report = parseReport(JSON.stringify({ overview: "API", steps: [step("h1", "h2")] }), files)
    expect(report.steps).toHaveLength(1)
    expect(report.steps[0].hunks.map((hunk) => hunk.file)).toEqual(["api.test.ts", "api.ts"])
    expect(report.steps[0].hunks[0].patch).toBe(files[0].patch)
  })
  test("one file can contribute different hunks to different aspects", () => {
    const files = [diff("a.ts", 2, "@@ -1 +1 @@\n-old\n+new\n@@ -50 +50 @@\n-other\n+changed\n")]
    const report = parseReport(JSON.stringify({ overview: "API", steps: [step("h2"), step("h1")] }), files)
    expect(report.steps[0].hunks[0].newStart).toBe(50)
    expect(report.steps[0].hunks[0].patch).not.toContain("+new")
  })
  test("excluded files do not renumber prompt anchors when resolving the response", () => {
    const files = [diff(".env"), diff("a.ts"), diff("bun.lock"), diff("z.ts")]
    const prepared = preparePrompt(files)
    expect(prepared.hunks.map((hunk) => hunk.id)).toEqual(["h2", "h4"])
    const report = parseReport(JSON.stringify({ overview: "API", steps: [step("h4")] }), prepared.included, prepared.hunks)
    expect(report.steps[0].hunks[0].file).toBe("z.ts")
  })
  test("partial hunks remain visible but never enter model evidence", () => {
    const files = [diff("a.ts", 1, "@@ -1,5 +1,5 @@\n-old\n+new"), diff("b.ts")]
    expect(indexHunks(files)[0].complete).toBe(false)
    expect(preparePrompt(files).hunks.map((hunk) => hunk.file)).toEqual(["b.ts"])
  })
  test("zero-line additions, deletions and binary metadata are preserved", () => {
    const hunks = indexHunks([diff("a.ts", 1, "@@ -0,0 +1 @@\n+new"), diff("b.ts", 0, "@@ -1 +0,0 @@\n-old"), diff("image.png", 0, "Binary files differ")])
    expect(hunks.every((hunk) => hunk.complete)).toBe(true)
    expect(hunks).toHaveLength(3)
  })
  test("mode and rename changes do not disappear behind code hunks", () => {
    const hunks = indexHunks([diff("new.ts", 1, "diff --git a/old.ts b/new.ts\nrename from old.ts\nrename to new.ts\nold mode 100644\nnew mode 100755\n@@ -1 +1 @@\n-old\n+new")])
    expect(hunks).toHaveLength(2)
    expect(hunks[0].patch).toContain("new mode 100755")
    expect(hunks[1].patch).toContain("+new")
  })
  test("generated-file matcher is conservative", () => {
    expect(generatedFile("pnpm-lock.yaml")).toBe(true)
    expect(generatedFile("app.min.js")).toBe(true)
    expect(generatedFile("src/lock.ts")).toBe(false)
    expect(generatedFile("src/generator.ts")).toBe(false)
  })
  test("observations are bounded and unknown kinds are dropped", () => {
    const report = parseReport(JSON.stringify({ overview: "API", steps: [{ ...step("h1"), observations: [
      { kind: "advice", note: "check everything" }, { kind: "cost", note: "dependency" },
      { kind: "limitation", note: "restriction" }, { kind: "decision", note: "choice" },
    ] }] }), [diff("a.ts")])
    expect(report.steps[0].observations.map((entry) => entry.kind)).toEqual(["cost", "limitation"])
  })
})

describe("snapshot fingerprint", () => {
  test("is independent of file ordering", async () => {
    const files = [diff("a.ts"), diff("b.ts")]
    expect(await fingerprint(files)).toBe(await fingerprint([...files].reverse()))
  })
  test("changes whenever a patch or completeness changes", async () => {
    const original = await fingerprint([diff("a.ts")])
    expect(await fingerprint([diff("a.ts", 1, "different")])).not.toBe(original)
    expect(await fingerprint([{ ...diff("a.ts"), more: true }])).not.toBe(original)
  })
})
