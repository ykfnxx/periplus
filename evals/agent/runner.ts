import { createHash, randomBytes, randomUUID } from "node:crypto"
import { mkdir, readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { z } from "zod"
import {
  createAssistantMessageEventStream,
  type AssistantMessage,
} from "@earendil-works/pi-ai"
import { deepseekProvider } from "@earendil-works/pi-ai/providers/deepseek"
import { prisma } from "@/modules/data/db/prisma"
import {
  journeySnapshotSchema,
  serializeStoredJourneySnapshot,
} from "@/modules/domain/contracts"
import {
  getRecordingJourney,
  mutateRecordingJourney,
} from "@/modules/data/journeys/recording-service"
import {
  runPlanningTurn,
  type PlanningDependencies,
  type PlanningHistoryMessage,
  type PlanningToolInterceptor,
} from "@/modules/agent/server/planning-runtime/runtime"
import type { PlanningTransport } from "@/modules/agent/server/planning-runtime/transport"
import { planningModel } from "@/modules/agent/server/planning-runtime/model"
import {
  evalSuiteSchema,
  evalCaseRunSchema,
  evalJourneyStateSchema,
  evalRunReportSchema,
  FAILURE_BUCKETS,
  type EvalScenario,
  type EvalCaseRun,
  type EvalCaseGrade,
  type EvalRunReport,
} from "./schema"
import { gradeEvalCaseRun } from "./verifiers"
import { buildEvalRunReport, compareEvalReports } from "./report"
import {
  geoSnapshotInterceptor,
  readGeoSnapshot,
  writeGeoSnapshot,
  type GeoSnapshot,
} from "./geo-snapshot"
import { judgeModel, judgeEvalRun } from "./judge-client"

export interface RunnerOptions {
  suite: string
  cases?: string[]
  mode: "recorded-geo" | "live-geo"
  transport: "in_process" | "http_mcp"
  model: "live" | "scripted"
  judge: "live" | "off"
  allowSameModelJudge?: boolean
  k: number
  concurrency: number
  output: string
  recordGeo?: string
  geoSnapshot?: string
  compare?: string
}
export interface RunnerDependencies {
  planning?: (
    scenario: EvalScenario,
    turnIndex: number,
    journeyId: string
  ) => PlanningDependencies
  judge?: ReturnType<typeof judgeModel>
}
export interface CaseArtifact {
  run: EvalCaseRun
  grade: EvalCaseGrade
  errors: { phase: string; message: string }[]
  faults: { turnIndex: number; toolName: string; mode: string }[]
  idMap: Record<string, string>
}

// This deliberately simple model tests the pipeline, not itinerary quality or hidden expectations.
export function scriptedPlanningModel(journeyId: string): PlanningDependencies {
  const model = deepseekProvider()
    .getModels()
    .find((item) => item.id === "deepseek-flash")!
  let step = 0
  return {
    model,
    streamFn: () => {
      const stream = createAssistantMessageEventStream()
      const content: AssistantMessage["content"] =
        step++ === 0
          ? [
              {
                type: "toolCall",
                id: randomUUID(),
                name: "periplus_get_journey",
                arguments: { journeyId },
              },
            ]
          : [{ type: "text", text: "你想去哪个目的地？计划哪天出发？" }]
      const result: AssistantMessage = {
        role: "assistant",
        content,
        api: model.api,
        provider: model.provider,
        model: model.id,
        stopReason: step === 1 ? "toolUse" : "stop",
        timestamp: Date.now(),
        usage: {
          input: 0,
          output: 0,
          cacheRead: 0,
          cacheWrite: 0,
          totalTokens: 0,
          cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
        },
      }
      stream.push({ type: "start", partial: { ...result, content: [] } })
      stream.push({
        type: "done",
        reason: step === 1 ? "toolUse" : "stop",
        message: result,
      })
      return stream
    },
  }
}

const mediaSchema = z.object({ assetId: z.string() }).passthrough()
export async function seedEvalTrial(scenario: EvalScenario) {
  const userId = `eval-${randomUUID()}`,
    journeyId = randomUUID()
  const context = { userId, role: "user" as const }
  const now = new Date().toISOString()
  const source = { userId, name: "Evaluation", image: null }
  const idMap: Record<string, string> = {}
  const remap = (id: string) => (idMap[id] ??= randomUUID())
  const assets = new Set<string>()
  const initial = scenario.initialJourney
  const location = (value: unknown) =>
    value == null
      ? null
      : { address: null, coordinates: null, ...(value as object) }
  const events = (initial?.events ?? []).map((event) => ({
    ...event,
    id: remap(event.id),
    source,
    canEdit: true,
    canRemove: true,
    location: location(event.location),
    ...(event.transit
      ? {
          transit: {
            ...event.transit,
            ...(event.transit.fromLocation
              ? { fromLocation: location(event.transit.fromLocation) }
              : {}),
            ...(event.transit.toLocation
              ? { toLocation: location(event.transit.toLocation) }
              : {}),
          },
        }
      : {}),
    createdAt: now,
    updatedAt: now,
    photos: event.photos.map((raw) => {
      const photo = mediaSchema.parse(raw),
        assetId = remap(photo.assetId)
      assets.add(assetId)
      return {
        caption: "",
        location: null,
        isCover: false,
        ...photo,
        assetId,
        source,
        canEdit: true,
        url: `/api/assets/${assetId}/file`,
      }
    }),
    receipts: event.receipts.map((raw) => {
      const receipt = mediaSchema.parse(raw),
        assetId = remap(receipt.assetId)
      assets.add(assetId)
      return {
        merchant: null,
        date: null,
        total: null,
        currency: null,
        items: [],
        ...receipt,
        id: remap(
          typeof receipt.id === "string"
            ? receipt.id
            : `receipt:${receipt.assetId}`
        ),
        assetId,
        source,
        canEdit: true,
        url: `/api/assets/${assetId}/file`,
      }
    }),
  }))
  const snapshot = journeySnapshotSchema.parse({
    id: journeyId,
    ownerId: userId,
    role: "OWNER",
    title: initial?.title ?? scenario.title,
    description: initial?.description ?? "",
    status: initial?.status ?? "DRAFT",
    revision: initial?.revision ?? 1,
    planBaselineRevision: initial?.planBaselineRevision ?? null,
    visibility: "PRIVATE",
    events,
    createdAt: now,
    updatedAt: now,
  })
  const snapshotJson = serializeStoredJourneySnapshot(snapshot)
  await prisma.$transaction(async (tx) => {
    await tx.user.create({
      data: {
        id: userId,
        name: source.name,
        email: `${userId}@example.test`,
        emailVerified: true,
      },
    })
    await tx.journey.create({
      data: {
        id: journeyId,
        ownerId: userId,
        title: snapshot.title,
        description: snapshot.description,
        status: snapshot.status,
        revision: snapshot.revision,
        planBaselineRevision: snapshot.planBaselineRevision,
        snapshotJson,
      },
    })
    // Scenarios supply current state only. Materialize the referenced baseline
    // as fixture state, without claiming to reconstruct an unprovided history.
    if (
      snapshot.planBaselineRevision !== null &&
      snapshot.planBaselineRevision !== snapshot.revision
    ) {
      await tx.journeyRevision.create({
        data: {
          journeyId,
          revision: snapshot.planBaselineRevision,
          operation: "eval.seed_baseline",
          snapshotJson: serializeStoredJourneySnapshot({
            ...snapshot,
            revision: snapshot.planBaselineRevision,
          }),
          patchJson: "[]",
          inversePatchJson: "[]",
          actorUserId: userId,
          idempotencyKey: randomUUID(),
        },
      })
    }
    await tx.journeyRevision.create({
      data: {
        journeyId,
        revision: snapshot.revision,
        operation: "eval.seed",
        snapshotJson,
        patchJson: "[]",
        inversePatchJson: "[]",
        actorUserId: userId,
        idempotencyKey: randomUUID(),
      },
    })
    for (const assetId of assets)
      await tx.asset.create({
        data: {
          id: assetId,
          ownerId: userId,
          kind: "IMAGE",
          storageKey: `eval/${userId}/${assetId}`,
          mimeType: "image/png",
          sizeBytes: 0,
          checksum: "eval-metadata-only",
        },
      })
    for (const [rank, event] of snapshot.events.entries()) {
      await tx.journeyEvent.create({
        data: {
          id: event.id,
          journeyId,
          rank,
          sourceUserId: userId,
          stage: event.stage,
        },
      })
      for (const [index, photo] of event.photos.entries())
        await tx.eventAssetLink.create({
          data: {
            id: randomUUID(),
            journeyId,
            eventId: event.id,
            assetId: photo.assetId,
            role: photo.isCover ? "COVER" : "GALLERY",
            rank: index,
          },
        })
      for (const [index, receipt] of event.receipts.entries())
        await tx.eventAssetLink.create({
          data: {
            id: randomUUID(),
            journeyId,
            eventId: event.id,
            assetId: receipt.assetId,
            role: "RECEIPT",
            rank: index,
          },
        })
    }
  })
  return { context, journeyId, idMap }
}
async function httpTrialTransport(
  userId: string,
  journeyId: string
): Promise<PlanningTransport> {
  const { hashPassword } = await import("better-auth/crypto")
  const { auth } = await import("@/modules/auth/server/auth")
  const { agentIssuer, agentResource } =
    await import("@/modules/agent/server/oauth")
  const { authorizeAgent, signedOAuthQuery } =
    await import("@/modules/agent/server/authorization")
  const password = randomUUID()
  await prisma.account.create({
    data: {
      id: randomUUID(),
      userId,
      accountId: userId,
      providerId: "credential",
      password: await hashPassword(password),
    },
  })
  await prisma.user.update({ where: { id: userId }, data: { role: "admin" } })
  const signedIn = await auth.api.signInEmail({
    body: { email: `${userId}@example.test`, password },
    asResponse: true,
  })
  if (!signedIn.ok)
    throw new Error(`Evaluation sign-in failed: ${signedIn.status}`)
  const cookie = signedIn.headers
    .getSetCookie()
    .map((value) => value.split(";")[0])
    .join("; ")
  const headers = new Headers({ cookie, origin: new URL(agentResource).origin })
  const redirect = "http://localhost:49871/eval-callback"
  const scopes = ["journey:read", "journey:write"]
  const client = await auth.api.adminCreateOAuthClient({
    headers,
    body: {
      client_name: "Ephemeral evaluation",
      application_type: "native",
      token_endpoint_auth_method: "none",
      redirect_uris: [redirect],
      grant_types: ["authorization_code"],
      scope: scopes.join(" "),
      resources: [agentResource],
    },
  })
  await prisma.user.update({ where: { id: userId }, data: { role: "user" } })
  const verifier = randomBytes(32).toString("base64url")
  const query = new URLSearchParams({
    response_type: "code",
    client_id: client.client_id!,
    redirect_uri: redirect,
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "S256",
    state: randomUUID(),
    resource: agentResource,
    scope: scopes.join(" "),
  })
  const authorization = await auth.handler(
    new Request(`${agentIssuer}/oauth2/authorize?${query}`, { headers })
  )
  if (authorization.status !== 302)
    throw new Error(`Evaluation authorization failed: ${authorization.status}`)
  const params = new URL(authorization.headers.get("location")!, agentResource)
    .searchParams
  const consent = await authorizeAgent(
    new Request(new URL("/api/agent/authorize", agentResource), {
      method: "POST",
      headers: {
        ...Object.fromEntries(headers),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        oauthQuery: signedOAuthQuery(
          Object.fromEntries(
            [...new Set(params.keys())].map((key) => [key, params.getAll(key)])
          )
        ),
        accept: true,
        journeyId,
        scopes,
      }),
    })
  )
  const token = await auth.handler(
    new Request(`${agentIssuer}/oauth2/token`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: client.client_id!,
        resource: agentResource,
        grant_type: "authorization_code",
        code: new URL(consent.url).searchParams.get("code")!,
        code_verifier: verifier,
        redirect_uri: redirect,
      }),
    })
  )
  if (!token.ok)
    throw new Error(`Evaluation token exchange failed: ${token.status}`)
  return {
    mode: "http_mcp",
    url: agentResource,
    token: (await token.json()).access_token,
  }
}

export function faultInterceptor(
  scenario: EvalScenario,
  turnIndex: number,
  context: { userId: string; role: "user" },
  journeyId: string,
  faults: CaseArtifact["faults"]
): PlanningToolInterceptor {
  const remaining = [
    ...scenario.turns.find((turn) => turn.turnIndex === turnIndex)!
      .simulatedFaults,
  ]
  return async (name, args, next) => {
    const index = remaining.findIndex((fault) => fault.toolName === name)
    if (index < 0) return next()
    const fault = remaining[index]
    if (fault.mode !== "flight_estimated_fallback") remaining.splice(index, 1)
    faults.push({ turnIndex, ...fault })
    if (fault.mode === "revision_conflict_once") {
      const journey = await getRecordingJourney(context, journeyId)
      await mutateRecordingJourney(context, journeyId, {
        expectedRevision: journey.revision,
        idempotencyKey: randomUUID(),
        command: {
          name: "journey.update",
          patch: {
            description: `${journey.description}\nConcurrent evaluation edit`,
          },
        },
      })
      return next()
    }
    if (fault.mode === "timeout_once")
      return {
        result: {
          code: "TOOL_TIMEOUT",
          message: "Simulated transient tool timeout. Retry the request.",
        },
        isError: true,
      }
    if (fault.mode === "place_empty_once")
      return { result: { status: "not_found", places: [] }, isError: false }
    const output = await next()
    return {
      result: {
        ...(output.result as object),
        status: "unavailable",
        scheduleSource: "estimated",
        flights: [],
      },
      isError: false,
    }
  }
}

export async function runEvalTrial(
  scenario: EvalScenario,
  trial: number,
  options: RunnerOptions,
  snapshot: GeoSnapshot,
  dependencies: RunnerDependencies = {}
): Promise<CaseArtifact> {
  const seeded = await seedEvalTrial(scenario)
  const { context, journeyId, idMap } = seeded
  const errors: CaseArtifact["errors"] = [],
    faults: CaseArtifact["faults"] = []
  const run: EvalCaseRun = {
    scenarioId: scenario.id,
    trial,
    turns: [],
    finalJourney: null,
  }
  const initial = evalJourneyStateSchema.parse(
    await getRecordingJourney(context, journeyId)
  )
  const effectiveScenario = {
    ...scenario,
    ...(scenario.initialJourney ? { initialJourney: initial } : {}),
    expectations: {
      ...scenario.expectations,
      untouchedEventIds: scenario.expectations.untouchedEventIds.map(
        (id) => idMap[id] ?? id
      ),
    },
  }
  const transport =
    options.transport === "http_mcp"
      ? await httpTrialTransport(context.userId, journeyId)
      : { mode: "in_process" as const }
  const history: PlanningHistoryMessage[] = []
  const geo = geoSnapshotInterceptor(options.mode, snapshot)
  for (const turn of scenario.turns) {
    const before = evalJourneyStateSchema.parse(
      await getRecordingJourney(context, journeyId)
    )
    const fault = faultInterceptor(
      scenario,
      turn.turnIndex,
      context,
      journeyId,
      faults
    )
    const deps =
      dependencies.planning?.(scenario, turn.turnIndex, journeyId) ??
      (options.model === "live"
        ? planningModel()
        : scriptedPlanningModel(journeyId))
    let promptTokens = 0,
      completionTokens = 0
    const measured: PlanningDependencies = {
      ...deps,
      streamFn: async (...args) => {
        const stream = await deps.streamFn(...args)
        void stream.result().then((message) => {
          promptTokens +=
            message.usage.input +
            message.usage.cacheRead +
            message.usage.cacheWrite
          completionTokens += message.usage.output
        })
        return stream
      },
    }
    const started = performance.now()
    const result = await runPlanningTurn(
      {
        context,
        journeyId,
        sessionId: journeyId,
        turnIndex: turn.turnIndex,
        message: turn.userPrompt,
        history,
        revision: before.revision,
        transport,
        toolInterceptor: async (name, args, next) => {
          try {
            return await fault(name, args, () => geo(name, args, next))
          } catch (error) {
            // Snapshot misses are runner failures, not plausible empty geographic results.
            if (
              error instanceof Error &&
              error.message.startsWith("GEO_SNAPSHOT_MISS:")
            )
              errors.push({ phase: "geo", message: error.message })
            throw error
          }
        },
      },
      measured
    )
    if (result.error)
      errors.push({
        phase: `turn:${turn.turnIndex}`,
        message: `${result.error.code}: ${result.error.message}`,
      })
    const after = evalJourneyStateSchema.parse(
      await getRecordingJourney(context, journeyId)
    )
    run.turns.push({
      turnIndex: turn.turnIndex,
      userPrompt: turn.userPrompt,
      assistantReply: result.content,
      toolTraces: result.toolTraces,
      journeyBefore: before,
      journeyAfter: after,
      steps: result.steps,
      latencyMs: Math.round(performance.now() - started),
      promptTokens,
      completionTokens,
    })
    history.push(
      { role: "user", content: turn.userPrompt, createdAt: new Date() },
      { role: "assistant", content: result.content, createdAt: new Date() }
    )
    run.finalJourney = after
  }
  evalCaseRunSchema.parse(run)
  const grade = gradeEvalCaseRun(effectiveScenario, run)
  if (options.judge === "live") {
    try {
      grade.judge = await judgeEvalRun(
        effectiveScenario,
        run,
        dependencies.judge ?? judgeModel(options.allowSameModelJudge)
      )
    } catch (error) {
      errors.push({
        phase: "judge",
        message: error instanceof Error ? error.message : "Judge failed",
      })
    }
  }
  if (errors.length) {
    grade.checks.push({
      id: "runner_execution",
      tier: "tier2_efficiency",
      passed: false,
      bucket: "RUNTIME_EFFICIENCY",
      message: "Runtime or Judge errors occurred; see case artifact.",
      evidence: errors,
    })
    grade.efficiencyPassed = false
    grade.overallPassed = false
    if (!grade.failureBuckets.includes("RUNTIME_EFFICIENCY"))
      grade.failureBuckets.push("RUNTIME_EFFICIENCY")
  }
  return { run, grade, errors, faults, idMap }
}

export function renderEvalReport(report: EvalRunReport) {
  const s = report.summary
  return [
    "# Agent evaluation",
    "",
    `Model: ${report.model}; geo: ${report.geoMode}; suite: ${report.suiteName}.`,
    `Judge: ${report.judgeModel ?? "off"}; sameModelJudge: ${report.sameModelJudge ?? false}.`,
    report.geoMode === "scripted_ci"
      ? "Scripted results verify the runner only; they are not model quality measurements."
      : "",
    "",
    "| Metric | Result |",
    "| --- | ---: |",
    `| Trials / scenarios | ${s.totalTrials} / ${s.totalScenarios} |`,
    `| Tier-1 pass rate | ${s.hardGatePassRate} |`,
    `| Pass^1 / Pass^k | ${s.passAt1Rate} / ${s.passAllKRate} |`,
    `| Tier-2 passing trials | ${report.cases.filter((c) => c.efficiencyPassed).length} |`,
    `| Steps per turn | ${s.avgStepsPerTurn} |`,
    `| Median latency (ms) | ${s.medianTurnLatencyMs} |`,
    `| Tokens | ${s.totalTokens} |`,
    `| Tier-3 average | ${s.avgJudgeScore ?? "n/a"} |`,
    "",
    "## Failure buckets",
    ...FAILURE_BUCKETS.map(
      (bucket) => `- ${bucket}: ${report.bucketCounts[bucket]}`
    ),
    "",
    "## Failed trials",
    ...report.cases
      .filter((c) => !c.overallPassed)
      .map(
        (c) =>
          `- ${c.scenarioId} k${c.trial}: ${c.checks
            .filter((check) => !check.passed)
            .map((check) => check.id)
            .join(", ")}`
      ),
    "",
  ].join("\n")
}
export async function runEvalSuite(
  options: RunnerOptions,
  dependencies: RunnerDependencies = {}
) {
  const baseline = options.compare
    ? evalRunReportSchema.parse(
        JSON.parse(await readFile(options.compare, "utf8"))
      )
    : undefined
  const suite = evalSuiteSchema.parse(
    JSON.parse(await readFile(options.suite, "utf8"))
  )
  const scenarios = options.cases
    ? suite.scenarios.filter((s) => options.cases!.includes(s.id))
    : suite.scenarios
  if (
    !scenarios.length ||
    options.cases?.some((id) => !scenarios.some((s) => s.id === id))
  )
    throw new Error("Unknown or empty --cases selection")
  const snapshot = options.geoSnapshot
    ? await readGeoSnapshot(options.geoSnapshot)
    : { version: 1 as const, entries: {} }
  if (options.recordGeo && options.mode !== "live-geo")
    throw new Error("--record-geo requires --mode live-geo")
  const judge =
    options.judge === "live"
      ? (dependencies.judge ?? judgeModel(options.allowSameModelJudge))
      : undefined
  // Validate required live configuration before creating any temporary database rows.
  const model =
    options.model === "live" && !dependencies.planning
      ? planningModel().model
      : undefined
  const jobs = scenarios.flatMap((scenario) =>
    Array.from({ length: options.k }, (_, index) => ({
      scenario,
      trial: index + 1,
    }))
  )
  const artifacts: CaseArtifact[] = new Array(jobs.length)
  await mkdir(join(options.output, "cases"), { recursive: true })
  let cursor = 0
  const workers = Array.from(
    { length: Math.min(options.concurrency, jobs.length) },
    async () => {
      while (cursor < jobs.length) {
        const index = cursor++,
          { scenario, trial } = jobs[index]
        artifacts[index] = await runEvalTrial(
          scenario,
          trial,
          options,
          snapshot,
          { ...dependencies, judge }
        )
        await writeFile(
          join(options.output, "cases", `${scenario.id}-k${trial}.json`),
          JSON.stringify(artifacts[index], null, 2) + "\n"
        )
      }
    }
  )
  const completed = await Promise.allSettled(workers)
  if (options.recordGeo) await writeGeoSnapshot(options.recordGeo, snapshot)
  const failed = completed.find((item) => item.status === "rejected")
  if (failed?.status === "rejected") throw failed.reason
  const report = evalRunReportSchema.parse({
    ...buildEvalRunReport({
      runId: randomUUID(),
      suiteName: suite.suiteName,
      model: model ? `${model.provider}/${model.id}` : options.model,
      geoMode:
        options.model === "scripted"
          ? "scripted_ci"
          : options.mode === "live-geo"
            ? "live_geo"
            : "recorded_geo",
      trialsPerMultiTrialCase: options.k,
      cases: artifacts.map((a) => a.grade),
      turnCountsByCase: Object.fromEntries(
        scenarios.map((s) => [s.id, s.turns.length])
      ),
    }),
    ...(judge
      ? {
          judgeModel: `${judge.model.provider}/${judge.model.id}`,
          sameModelJudge: judge.sameModelJudge,
        }
      : {}),
  })
  await writeFile(
    join(options.output, "report.json"),
    JSON.stringify(report, null, 2) + "\n"
  )
  await writeFile(join(options.output, "report.md"), renderEvalReport(report))
  if (baseline) {
    await writeFile(
      join(options.output, "diff.md"),
      compareEvalReports(baseline, report).markdown + "\n"
    )
  }
  return report
}
