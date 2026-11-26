/** Semantic host tokens with deliberately distinct colors for paint assertions. */
export function themeFixture(mode: "dark" | "light") {
  const light = mode === "light"
  const accent = light ? "#2455aa" : "#88aaff"
  const text = light ? "#20242c" : "#e2e6ee"
  const base = light ? "#ffffff" : "#10141c"
  return {
    syntax: { keyword: light ? "#723b99" : "#cda0e8", string: light ? "#367844" : "#a1d19b",
      number: light ? "#98591c" : "#e4b486", function: accent, type: accent, variable: text,
      operator: text, punctuation: text, comment: light ? "#626878" : "#99a3b5" },
    text: {
      base: text, muted: light ? "#626878" : "#99a3b5",
      action: { primary: { base: accent } },
      feedback: { success: { base: light ? "#24643c" : "#8cccaa" },
        warning: { base: light ? "#785000" : "#ddbd77" }, error: { base: "#cc6677" }, info: { base: accent } },
    },
    background: { base, raised: { base: light ? "#f2f4f8" : "#1b2230", high: light ? "#e5e9f0" : "#252e40" },
      feedback: { warning: { base: light ? "#fff4dc" : "#332a18" },
        error: { base: light ? "#ffe4e8" : "#331e24" }, info: { base: light ? "#e7efff" : "#1c2840" } },
    },
    border: { base: light ? "#bbc4d4" : "#46516a" },
    diff: { text: { added: light ? "#285d39" : "#9ccca8", removed: light ? "#9a3345" : "#e6a1ad", context: text, hunkHeader: accent },
      background: { added: light ? "#e3f3e6" : "#1b3024", removed: light ? "#fbe6e9" : "#35212a" } },
  }
}
