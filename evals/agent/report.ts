import {
  FAILURE_BUCKETS,
  type EvalCaseGrade,
  type EvalRunReport,
  type FailureBucket,
} from "./schema"

function median(values: readonly number[]): number {
  if (values.length === 0) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 0
    ? (sorted[mid - 1] + sorted[mid]) / 2
    : sorted[mid]
}

function meanOrNull(values: readonly number[]): number | null {
  if (values.length === 0) return null
  return Number(
    (values.reduce((sum, v) => sum + v, 0) / values.length).toFixed(3)
  )
}

export function buildEvalRunReport(input: {
  runId: string
  suiteName: "dev" | "holdout"
  model: string
  geoMode: "recorded_geo" | "live_geo" | "scripted_ci"
  trialsPerMultiTrialCase: number
  cases: EvalCaseGrade[]
  turnCountsByCase?: Record<string, number>
}): EvalRunReport {
  const byScenario = new Map<string, EvalCaseGrade[]>()
  for (const grade of input.cases) {
    const list = byScenario.get(grade.scenarioId) ?? []
    list.push(grade)
    byScenario.set(grade.scenarioId, list)
  }

  const totalScenarios = byScenario.size
  const totalTrials = input.cases.length
  const hardGatePassedCount = input.cases.filter((c) => c.hardGatePassed).length

  let passAt1Count = 0
  let passAllKCount = 0
  for (const trials of byScenario.values()) {
    const sorted = [...trials].sort((a, b) => a.trial - b.trial)
    if (sorted[0]?.hardGatePassed) passAt1Count += 1
    if (sorted.every((t) => t.hardGatePassed)) passAllKCount += 1
  }

  const backtrackingValues = input.cases
    .map((c) => c.metrics.maxBacktrackingRatio)
    .filter((v): v is number => v !== null)
  const retentionValues = input.cases
    .map((c) => c.metrics.untouchedRetentionRatio)
    .filter((v): v is number => v !== null)
  const judgeScores = input.cases
    .map((c) => c.judge?.average)
    .filter((v): v is number => v !== undefined)

  const totalRecordedViolations = input.cases.reduce(
    (sum, c) => sum + c.metrics.recordedViolations,
    0
  )
  const totalSteps = input.cases.reduce(
    (sum, c) => sum + c.metrics.totalSteps,
    0
  )
  const totalTurns = input.cases.reduce(
    (sum, c) => sum + (input.turnCountsByCase?.[c.scenarioId] ?? 1),
    0
  )
  const avgTurnLatencies = input.cases.map(
    (c) =>
      c.metrics.totalLatencyMs / (input.turnCountsByCase?.[c.scenarioId] ?? 1)
  )
  const totalTokens = input.cases.reduce(
    (sum, c) => sum + c.metrics.totalTokens,
    0
  )

  const bucketCounts = Object.fromEntries(
    FAILURE_BUCKETS.map((bucket) => [bucket, 0])
  ) as Record<FailureBucket, number>
  for (const grade of input.cases) {
    for (const bucket of grade.failureBuckets) {
      bucketCounts[bucket] += 1
    }
  }

  return {
    runId: input.runId,
    suiteName: input.suiteName,
    model: input.model,
    geoMode: input.geoMode,
    createdAt: new Date().toISOString(),
    trialsPerMultiTrialCase: input.trialsPerMultiTrialCase,
    summary: {
      totalScenarios,
      totalTrials,
      hardGatePassRate:
        totalTrials === 0
          ? 0
          : Number((hardGatePassedCount / totalTrials).toFixed(4)),
      passAt1Rate:
        totalScenarios === 0
          ? 0
          : Number((passAt1Count / totalScenarios).toFixed(4)),
      passAllKRate:
        totalScenarios === 0
          ? 0
          : Number((passAllKCount / totalScenarios).toFixed(4)),
      avgBacktrackingRatio: meanOrNull(backtrackingValues),
      avgUntouchedRetention: meanOrNull(retentionValues),
      totalRecordedViolations,
      avgStepsPerTurn:
        totalTurns === 0 ? 0 : Number((totalSteps / totalTurns).toFixed(2)),
      medianTurnLatencyMs: Math.round(median(avgTurnLatencies)),
      totalTokens,
      avgJudgeScore: meanOrNull(judgeScores),
    },
    bucketCounts,
    cases: input.cases,
  }
}

export interface EvalReportDiff {
  baselineRunId: string
  candidateRunId: string
  improvedScenarios: string[]
  regressedScenarios: string[]
  markdown: string
}

function scenarioPassMap(report: EvalRunReport): Map<string, boolean> {
  const byScenario = new Map<string, EvalCaseGrade[]>()
  for (const grade of report.cases) {
    const list = byScenario.get(grade.scenarioId) ?? []
    list.push(grade)
    byScenario.set(grade.scenarioId, list)
  }
  const map = new Map<string, boolean>()
  for (const [id, trials] of byScenario.entries()) {
    map.set(
      id,
      trials.every((t) => t.hardGatePassed)
    )
  }
  return map
}

function fmtPct(value: number): string {
  return `${(value * 100).toFixed(1)}%`
}

function fmtDeltaPct(after: number, before: number): string {
  const diff = (after - before) * 100
  const sign = diff > 0 ? "+" : ""
  return `${sign}${diff.toFixed(1)}pp`
}

export function compareEvalReports(
  baseline: EvalRunReport,
  candidate: EvalRunReport
): EvalReportDiff {
  const baseMap = scenarioPassMap(baseline)
  const candMap = scenarioPassMap(candidate)
  const allIds = [...new Set([...baseMap.keys(), ...candMap.keys()])].sort()

  const improvedScenarios: string[] = []
  const regressedScenarios: string[] = []
  for (const id of allIds) {
    const before = baseMap.get(id)
    const after = candMap.get(id)
    if (before === false && after === true) improvedScenarios.push(id)
    if (before === true && after === false) regressedScenarios.push(id)
  }

  const lines = [
    `# Eval Comparison: ${baseline.runId} -> ${candidate.runId}`,
    "",
    `- Suite: ${candidate.suiteName} | Model: ${candidate.model} | Geo mode: ${candidate.geoMode}`,
    "",
    "| Metric | Baseline | Candidate | Delta |",
    "| --- | ---: | ---: | ---: |",
    `| Hard Gate Pass Rate | ${fmtPct(baseline.summary.hardGatePassRate)} | ${fmtPct(candidate.summary.hardGatePassRate)} | ${fmtDeltaPct(candidate.summary.hardGatePassRate, baseline.summary.hardGatePassRate)} |`,
    `| Pass^1 Rate | ${fmtPct(baseline.summary.passAt1Rate)} | ${fmtPct(candidate.summary.passAt1Rate)} | ${fmtDeltaPct(candidate.summary.passAt1Rate, baseline.summary.passAt1Rate)} |`,
    `| Pass^k Rate | ${fmtPct(baseline.summary.passAllKRate)} | ${fmtPct(candidate.summary.passAllKRate)} | ${fmtDeltaPct(candidate.summary.passAllKRate, baseline.summary.passAllKRate)} |`,
    `| Recorded Violations | ${baseline.summary.totalRecordedViolations} | ${candidate.summary.totalRecordedViolations} | ${candidate.summary.totalRecordedViolations - baseline.summary.totalRecordedViolations} |`,
    `| Avg Backtracking Ratio | ${baseline.summary.avgBacktrackingRatio ?? "n/a"} | ${candidate.summary.avgBacktrackingRatio ?? "n/a"} | - |`,
    `| Avg Steps / Turn | ${baseline.summary.avgStepsPerTurn} | ${candidate.summary.avgStepsPerTurn} | ${(candidate.summary.avgStepsPerTurn - baseline.summary.avgStepsPerTurn).toFixed(2)} |`,
    `| Median Turn Latency (ms) | ${baseline.summary.medianTurnLatencyMs} | ${candidate.summary.medianTurnLatencyMs} | ${candidate.summary.medianTurnLatencyMs - baseline.summary.medianTurnLatencyMs} |`,
    `| Avg Judge Score | ${baseline.summary.avgJudgeScore ?? "n/a"} | ${candidate.summary.avgJudgeScore ?? "n/a"} | - |`,
    "",
    "## Failure Buckets",
    ...FAILURE_BUCKETS.map(
      (bucket) =>
        `- ${bucket}: ${baseline.bucketCounts[bucket]} -> ${candidate.bucketCounts[bucket]}`
    ),
    "",
    `## Improved (${improvedScenarios.length})`,
    improvedScenarios.length ? improvedScenarios.join(", ") : "None",
    "",
    `## Regressed (${regressedScenarios.length})`,
    regressedScenarios.length ? regressedScenarios.join(", ") : "None",
  ]

  return {
    baselineRunId: baseline.runId,
    candidateRunId: candidate.runId,
    improvedScenarios,
    regressedScenarios,
    markdown: lines.join("\n"),
  }
}
