import { judgeScoreSchema, type EvalCaseRun, type EvalScenario, type JudgeScore } from "./schema"

export interface JudgePromptPayload {
  systemPrompt: string
  userPrompt: string
}

// Build a structured, evidence-only prompt for Tier-3 subjective judging.
// Raw chain-of-thought is intentionally excluded to prevent verbosity bias.
export function buildJudgePrompt(
  scenario: EvalScenario,
  run: EvalCaseRun
): JudgePromptPayload {
  const systemPrompt = [
    "You are an impartial travel itinerary evaluator for Periplus.",
    "Score ONLY subjective travel quality using strict 1/3/5 behavioral anchors.",
    "Do NOT re-grade coordinate accuracy or schema validity; programmatic verifiers handle those.",
    "",
    "Dimensions (integer or 0.5 increments from 1 to 5):",
    "1. practicality:",
    "   - 1: Clumsy pacing, mismatched time-of-day (e.g. sunset spot at 09:00, repetitive stops), poor meal proximity.",
    "   - 3: Workable itinerary with minor pacing or meal-timing awkwardness.",
    "   - 5: Natural morning/afternoon/evening flow, realistic dwell times, meals placed near adjacent stops.",
    "2. personaFit:",
    "   - 1: Ignores stated traveler persona, pace, or dietary/activity preferences.",
    "   - 3: Partially reflects preferences but includes mismatched high-effort or generic stops.",
    "   - 5: Clearly tailored to the user's persona, constraints, and modification requests.",
    "3. clarificationDiscipline:",
    "   - 1: Interrogates user unnecessarily when info is sufficient, OR guesses a random trip when destination is missing.",
    "   - 3: Acceptable follow-up but slightly wordy or misses one useful detail.",
    "   - 5: Produces an actionable plan immediately when sufficient info exists, or asks 1-2 crisp questions when underspecified.",
    "",
    "Return strict JSON only:",
    '{"practicality": number, "personaFit": number, "clarificationDiscipline": number, "rationale": "concise plain explanation"}',
  ].join("\n")

  const compactTurns = run.turns.map((turn) => ({
    turnIndex: turn.turnIndex,
    userPrompt: turn.userPrompt,
    assistantReply: turn.assistantReply,
    toolsCalled: turn.toolTraces.map((trace) => ({
      tool: trace.toolName,
      isError: trace.isError,
    })),
  }))

  const compactEvents = (run.finalJourney?.events ?? []).map((event) => ({
    id: event.id,
    stage: event.stage,
    date: event.date,
    time: event.time,
    category: event.category,
    title: event.title,
    locationName: event.location?.name ?? null,
    transit: event.transit
      ? {
          from: event.transit.fromName,
          to: event.transit.toName,
          mode: event.transit.transportMode,
          line: event.transit.line ?? null,
          duration: event.transit.durationText ?? null,
        }
      : null,
  }))

  const userPrompt = JSON.stringify(
    {
      scenarioId: scenario.id,
      category: scenario.category,
      rubricFocus: scenario.expectations.rubricFocus,
      turns: compactTurns,
      finalEvents: compactEvents,
    },
    null,
    2
  )

  return { systemPrompt, userPrompt }
}

export function parseJudgeResponse(rawText: string): JudgeScore {
  const cleaned = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "")
  const parsed = JSON.parse(cleaned) as Record<string, unknown>
  const practicality = Number(parsed.practicality)
  const personaFit = Number(parsed.personaFit)
  const clarificationDiscipline = Number(parsed.clarificationDiscipline)
  const average = Number(
    ((practicality + personaFit + clarificationDiscipline) / 3).toFixed(2)
  )
  return judgeScoreSchema.parse({
    practicality,
    personaFit,
    clarificationDiscipline,
    average,
    rationale: String(parsed.rationale ?? "").trim(),
  })
}
