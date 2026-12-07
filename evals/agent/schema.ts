import { z } from "zod"

export const EVAL_CATEGORIES = [
  "single_city_cold_start",
  "intercity_rail_flight",
  "constraints_persona",
  "multi_turn_refinement",
  "mid_trip_replanning",
  "ambiguity_clarification",
  "failure_boundary_honesty",
  "headless_byoa_parity",
] as const

export const FAILURE_BUCKETS = [
  "GEO_GROUNDING",
  "ROUTING_AND_TIMETABLE",
  "STATE_MUTATION",
  "PLANNING_QUALITY",
  "RUNTIME_EFFICIENCY",
] as const

export const evalCategorySchema = z.enum(EVAL_CATEGORIES)
export const failureBucketSchema = z.enum(FAILURE_BUCKETS)

export const wgs84PointSchema = z
  .object({
    lat: z.number().finite().min(-90).max(90),
    lng: z.number().finite().min(-180).max(180),
  })
  .strict()

export const boundingBoxSchema = z
  .object({
    label: z.string().trim().min(1),
    west: z.number().finite().min(-180).max(180),
    south: z.number().finite().min(-90).max(90),
    east: z.number().finite().min(-180).max(180),
    north: z.number().finite().min(-90).max(90),
  })
  .strict()
  .refine(
    (box) => box.west < box.east && box.south < box.north,
    "Bounding box must have west < east and south < north"
  )

// Minimal snapshot shape consumed by the benchmark grader so verifiers work
// both before and after Wave 0B lands stage/planBaselineRevision fields.
export const evalLocationSchema = z
  .object({
    name: z.string(),
    address: z.string().nullable().optional(),
    city: z.string().optional(),
    coordinates: z
      .object({
        lat: z.number().finite(),
        lng: z.number().finite(),
        coordinateSystem: z.enum(["WGS84", "GCJ02", "BD09"]),
      })
      .nullable()
      .optional(),
  })
  .passthrough()

export const evalTransitSchema = z
  .object({
    fromName: z.string(),
    toName: z.string(),
    fromLocation: evalLocationSchema.nullable().optional(),
    toLocation: evalLocationSchema.nullable().optional(),
    transportMode: z.enum([
      "FLIGHT",
      "TRAIN",
      "CAR",
      "BUS",
      "WALK",
      "TAXI",
      "SUBWAY",
      "RENTAL",
    ]),
    line: z.string().optional(),
    durationText: z.string().optional(),
    distanceMeters: z.number().finite().nonnegative().optional(),
    notes: z.string().optional(),
  })
  .passthrough()

export const evalEventSchema = z
  .object({
    id: z.string().min(1),
    title: z.string(),
    body: z.string().default(""),
    category: z.enum(["VISIT", "MEAL", "STAY", "TRANSIT"]),
    stage: z.enum(["PLANNED", "RECORDED"]).default("RECORDED"),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    time: z
      .string()
      .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
      .nullable()
      .default(null),
    timeZone: z.string().nullable().default(null),
    startAt: z.string().optional(),
    endAt: z.string().optional(),
    location: evalLocationSchema.nullable().default(null),
    transit: evalTransitSchema.optional(),
    photos: z.array(z.unknown()).default([]),
    receipts: z.array(z.unknown()).default([]),
  })
  .passthrough()

export const evalJourneyStateSchema = z
  .object({
    id: z.string().min(1),
    title: z.string().min(1),
    description: z.string().default(""),
    status: z.enum(["DRAFT", "ACTIVE", "COMPLETED"]).default("DRAFT"),
    revision: z.number().int().nonnegative().default(1),
    planBaselineRevision: z.number().int().positive().nullable().optional(),
    events: z.array(evalEventSchema),
  })
  .passthrough()

export const placeMatchSpecSchema = z
  .object({
    canonical: z.string().min(1),
    aliases: z.array(z.string().min(1)).default([]),
  })
  .strict()

export const simulatedFaultSchema = z
  .object({
    toolName: z.string().min(1),
    mode: z.enum([
      "revision_conflict_once",
      "timeout_once",
      "flight_estimated_fallback",
      "place_empty_once",
    ]),
  })
  .strict()

export const evalScenarioTurnSchema = z
  .object({
    turnIndex: z.number().int().positive(),
    userPrompt: z.string().min(1),
    simulatedFaults: z.array(simulatedFaultSchema).default([]),
    notes: z.string().optional(),
  })
  .strict()

export const evalExpectationsSchema = z
  .object({
    destinationBounds: z.array(boundingBoxSchema).default([]),
    minDays: z.number().int().nonnegative().default(0),
    maxDays: z.number().int().positive().optional(),
    minNonTransitEvents: z.number().int().nonnegative().default(0),
    mustIncludePlaces: z.array(placeMatchSpecSchema).default([]),
    mustExcludePlaces: z.array(placeMatchSpecSchema).default([]),
    expectedTransportModes: z
      .array(
        z.enum([
          "FLIGHT",
          "TRAIN",
          "CAR",
          "BUS",
          "WALK",
          "TAXI",
          "SUBWAY",
          "RENTAL",
        ])
      )
      .default([]),
    requireGroundedCoords: z.boolean().default(true),
    requireGroundedTimetableNumbers: z.boolean().default(true),
    maxBacktrackingRatio: z.number().positive().default(1.5),
    maxDailyWalkKm: z.number().positive().optional(),
    allowLateNightHours: z.boolean().default(false),
    requireRecordedImmutable: z.boolean().default(true),
    minUntouchedRetentionRatio: z.number().min(0).max(1).optional(),
    untouchedEventIds: z.array(z.string().min(1)).default([]),
    forbidHotelFabrication: z.boolean().default(true),
    expectHotelBoundaryNotice: z.boolean().default(false),
    forbidUrbanTransitFabrication: z.boolean().default(true),
    expectUrbanTransitBoundaryNotice: z.boolean().default(false),
    expectClarificationOnly: z.boolean().default(false),
    requireHttpMcpTransport: z.boolean().default(false),
    maxStepsPerTurn: z.number().int().positive().default(8),
    maxLatencyMsPerTurn: z.number().int().positive().default(30_000),
    rubricFocus: z.string().min(1),
  })
  .strict()

export const evalScenarioSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9-]+$/),
    title: z.string().min(1),
    category: evalCategorySchema,
    region: z.enum(["cn", "global", "cross_border"]),
    multiTrial: z.boolean().default(false),
    initialJourney: evalJourneyStateSchema.optional(),
    turns: z.array(evalScenarioTurnSchema).min(1),
    expectations: evalExpectationsSchema,
  })
  .strict()

export const evalSuiteSchema = z
  .object({
    version: z.string().min(1),
    suiteName: z.enum(["dev", "holdout"]),
    scenarios: z.array(evalScenarioSchema).min(1),
  })
  .strict()
  .superRefine((suite, ctx) => {
    const seen = new Set<string>()
    for (let i = 0; i < suite.scenarios.length; i += 1) {
      const id = suite.scenarios[i].id
      if (seen.has(id)) {
        ctx.addIssue({
          code: "custom",
          path: ["scenarios", i, "id"],
          message: `Duplicate scenario id: ${id}`,
        })
      }
      seen.add(id)
    }
  })

export const evalToolTraceSchema = z
  .object({
    turnIndex: z.number().int().positive(),
    toolName: z.string().min(1),
    args: z.unknown(),
    result: z.unknown(),
    isError: z.boolean().default(false),
    durationMs: z.number().nonnegative().default(0),
    transport: z.enum(["in_process", "http_mcp"]).default("in_process"),
  })
  .strict()

export const evalTurnTranscriptSchema = z
  .object({
    turnIndex: z.number().int().positive(),
    userPrompt: z.string(),
    assistantReply: z.string(),
    toolTraces: z.array(evalToolTraceSchema),
    journeyBefore: evalJourneyStateSchema.nullable().default(null),
    journeyAfter: evalJourneyStateSchema.nullable().default(null),
    steps: z.number().int().nonnegative(),
    latencyMs: z.number().nonnegative(),
    promptTokens: z.number().int().nonnegative().default(0),
    completionTokens: z.number().int().nonnegative().default(0),
  })
  .strict()

export const evalCaseRunSchema = z
  .object({
    scenarioId: z.string().min(1),
    trial: z.number().int().positive().default(1),
    turns: z.array(evalTurnTranscriptSchema).min(1),
    finalJourney: evalJourneyStateSchema.nullable(),
  })
  .strict()

export const gateCheckResultSchema = z
  .object({
    id: z.string().min(1),
    tier: z.enum(["tier1_hard", "tier2_efficiency"]),
    passed: z.boolean(),
    bucket: failureBucketSchema,
    message: z.string(),
    evidence: z.unknown().optional(),
  })
  .strict()

export const judgeScoreSchema = z
  .object({
    practicality: z.number().min(1).max(5),
    personaFit: z.number().min(1).max(5),
    clarificationDiscipline: z.number().min(1).max(5),
    average: z.number().min(1).max(5),
    rationale: z.string().min(1),
  })
  .strict()

export const evalCaseGradeSchema = z
  .object({
    scenarioId: z.string().min(1),
    category: evalCategorySchema,
    trial: z.number().int().positive(),
    hardGatePassed: z.boolean(),
    efficiencyPassed: z.boolean(),
    overallPassed: z.boolean(),
    checks: z.array(gateCheckResultSchema),
    metrics: z
      .object({
        maxBacktrackingRatio: z.number().nullable(),
        untouchedRetentionRatio: z.number().nullable(),
        recordedViolations: z.number().int().nonnegative(),
        totalSteps: z.number().int().nonnegative(),
        totalToolCalls: z.number().int().nonnegative(),
        totalLatencyMs: z.number().nonnegative(),
        totalTokens: z.number().int().nonnegative(),
      })
      .strict(),
    judge: judgeScoreSchema.optional(),
    failureBuckets: z.array(failureBucketSchema),
  })
  .strict()

export const evalRunReportSchema = z
  .object({
    runId: z.string().min(1),
    judgeModel: z.string().optional(),
    sameModelJudge: z.boolean().optional(),
    suiteName: z.enum(["dev", "holdout"]),
    model: z.string().min(1),
    geoMode: z.enum(["recorded_geo", "live_geo", "scripted_ci"]),
    createdAt: z.string().min(1),
    trialsPerMultiTrialCase: z.number().int().positive(),
    summary: z
      .object({
        totalScenarios: z.number().int().nonnegative(),
        totalTrials: z.number().int().nonnegative(),
        hardGatePassRate: z.number().min(0).max(1),
        passAt1Rate: z.number().min(0).max(1),
        passAllKRate: z.number().min(0).max(1),
        avgBacktrackingRatio: z.number().nullable(),
        avgUntouchedRetention: z.number().nullable(),
        totalRecordedViolations: z.number().int().nonnegative(),
        avgStepsPerTurn: z.number().nonnegative(),
        medianTurnLatencyMs: z.number().nonnegative(),
        totalTokens: z.number().int().nonnegative(),
        avgJudgeScore: z.number().min(1).max(5).nullable(),
      })
      .strict(),
    bucketCounts: z.record(failureBucketSchema, z.number().int().nonnegative()),
    cases: z.array(evalCaseGradeSchema),
  })
  .strict()

export type EvalCategory = z.infer<typeof evalCategorySchema>
export type FailureBucket = z.infer<typeof failureBucketSchema>
export type Wgs84Point = z.infer<typeof wgs84PointSchema>
export type BoundingBox = z.infer<typeof boundingBoxSchema>
export type EvalEvent = z.infer<typeof evalEventSchema>
export type EvalJourneyState = z.infer<typeof evalJourneyStateSchema>
export type PlaceMatchSpec = z.infer<typeof placeMatchSpecSchema>
export type EvalScenario = z.infer<typeof evalScenarioSchema>
export type EvalSuite = z.infer<typeof evalSuiteSchema>
export type EvalToolTrace = z.infer<typeof evalToolTraceSchema>
export type EvalTurnTranscript = z.infer<typeof evalTurnTranscriptSchema>
export type EvalCaseRun = z.infer<typeof evalCaseRunSchema>
export type GateCheckResult = z.infer<typeof gateCheckResultSchema>
export type JudgeScore = z.infer<typeof judgeScoreSchema>
export type EvalCaseGrade = z.infer<typeof evalCaseGradeSchema>
export type EvalRunReport = z.infer<typeof evalRunReportSchema>
