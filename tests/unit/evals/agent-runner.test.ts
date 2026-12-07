// @vitest-environment node
import { mkdtemp, readFile, writeFile, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, describe, expect, it, vi } from "vitest"
import { prisma } from "@/modules/data/db/prisma"
import { getRecordingJourney } from "@/modules/data/journeys/recording-service"
import {
  evalScenarioSchema,
  evalSuiteSchema,
  evalRunReportSchema,
} from "@/evals/agent/schema"
import {
  runEvalTrial,
  runEvalSuite,
  seedEvalTrial,
  type RunnerOptions,
} from "@/evals/agent/runner"
import {
  geoSnapshotKey,
  geoSnapshotInterceptor,
  readGeoSnapshot,
  writeGeoSnapshot,
  type GeoSnapshot,
} from "@/evals/agent/geo-snapshot"
import { judgeModel, judgeEvalRun } from "@/evals/agent/judge-client"
import {
  parseRunnerOptions,
  requireDisposableDatabase,
} from "@/evals/agent/cli"
import {
  scripted,
  call,
  say,
  batch,
  add,
  lastTool,
} from "../modules/agent/planning-fixture"

const dirs: string[] = []
async function directory() {
  const path = await mkdtemp(join(tmpdir(), "periplus-eval-"))
  dirs.push(path)
  return path
}
afterEach(async () => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
  await Promise.all(
    dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true }))
  )
})
const scenario = () =>
  evalScenarioSchema.parse({
    id: "runner-contract",
    title: "Runner contract",
    category: "ambiguity_clarification",
    region: "global",
    turns: [{ turnIndex: 1, userPrompt: "去哪里旅行？" }],
    expectations: { rubricFocus: "Runner contract", maxStepsPerTurn: 20 },
  })
const options = (output: string): RunnerOptions => ({
  suite: "",
  mode: "recorded-geo",
  transport: "in_process",
  model: "scripted",
  judge: "off",
  k: 1,
  concurrency: 3,
  output,
})
const point = { lat: 1.3, lng: 103.8 }
const placeArgs = { query: "Garden", city: "Singapore" }
const routeArgs = { from: point, to: { lat: 1.31, lng: 103.81 }, mode: "WALK" }
const flightArgs = {
  fromCity: "Singapore",
  toCity: "Tokyo",
  date: "2026-12-15",
}

describe("evaluation runner", () => {
  it("normalizes and replays all five geographic tools without falling through on missing keys", async () => {
    const snapshot: GeoSnapshot = { version: 1, entries: {} }
    const calls: [string, Record<string, unknown>][] = [
      ["periplus_search_place", placeArgs],
      ["periplus_plan_route", routeArgs],
      [
        "periplus_plan_route_matrix",
        { locations: [point, routeArgs.to], mode: "WALK" },
      ],
      [
        "periplus_search_trains",
        { fromCity: "上海", toCity: "杭州", date: "2026-12-15" },
      ],
      ["periplus_search_flights", flightArgs],
    ]
    const record = geoSnapshotInterceptor("live-geo", snapshot)
    for (const [name, args] of calls)
      await record(name, args, async () => ({
        result: { tool: name },
        isError: false,
      }))
    const path = join(await directory(), "geo.json")
    await writeGeoSnapshot(path, snapshot)
    const replay = geoSnapshotInterceptor(
      "recorded-geo",
      await readGeoSnapshot(path)
    )
    const next = vi.fn(async () => ({ result: {}, isError: false }))
    for (const [name, args] of calls)
      expect(await replay(name, args, next)).toMatchObject({
        result: { tool: name },
      })
    expect(
      geoSnapshotKey("periplus_search_place", {
        city: "Singapore",
        query: "  Garden  ",
        limit: 5,
      })
    ).toBe(geoSnapshotKey("periplus_search_place", placeArgs))
    await expect(
      replay("periplus_search_place", { query: "Missing" }, next)
    ).rejects.toThrow("GEO_SNAPSHOT_MISS")
    expect(next).not.toHaveBeenCalled()
  })

  it("seeds isolated copies of every dev initial state including stage, location, photos and receipts", async () => {
    const dev = evalSuiteSchema.parse(
      JSON.parse(await readFile("evals/agent/datasets/dev.json", "utf8"))
    )
    for (const entry of dev.scenarios.filter((s) => s.initialJourney)) {
      const a = await seedEvalTrial(entry),
        b = await seedEvalTrial(entry)
      const [first, second] = await Promise.all([
        getRecordingJourney(a.context, a.journeyId),
        getRecordingJourney(b.context, b.journeyId),
      ])
      expect(first.id).not.toBe(second.id)
      expect(first.events.map((e) => e.id)).not.toEqual(
        second.events.map((e) => e.id)
      )
      expect(first).toMatchObject({
        title: entry.initialJourney!.title,
        status: entry.initialJourney!.status,
        revision: entry.initialJourney!.revision,
      })
      for (const [i, event] of entry.initialJourney!.events.entries()) {
        expect(first.events[i]).toMatchObject({
          title: event.title,
          body: event.body,
          stage: event.stage,
          location: event.location,
        })
        expect(first.events[i].photos).toHaveLength(event.photos.length)
        expect(first.events[i].receipts).toHaveLength(event.receipts.length)
      }
    }
  })

  it("executes all four faults through the Pi loop, recovers from a real revision conflict and retains immutable trial evidence", async () => {
    const entry = scenario()
    entry.turns[0].simulatedFaults = [
      { toolName: "periplus_search_place", mode: "place_empty_once" },
      { toolName: "periplus_plan_route", mode: "timeout_once" },
      {
        toolName: "periplus_search_flights",
        mode: "flight_estimated_fallback",
      },
      { toolName: "periplus_batch_events", mode: "revision_conflict_once" },
    ]
    const snapshot: GeoSnapshot = {
      version: 1,
      entries: {
        [geoSnapshotKey("periplus_search_place", placeArgs)]: {
          result: {
            status: "ok",
            places: [
              {
                name: "Garden",
                coordinate: { ...point, coordinateSystem: "WGS84" },
              },
            ],
          },
          isError: false,
        },
        [geoSnapshotKey("periplus_plan_route", routeArgs)]: {
          result: {
            status: "ok",
            mode: "WALK",
            distanceMeters: 1500,
            durationSeconds: 1200,
            durationText: "20 min",
          },
          isError: false,
        },
        [geoSnapshotKey("periplus_search_flights", flightArgs)]: {
          result: {
            status: "ok",
            scheduleSource: "live",
            flights: [{ flightNumber: "SQ123" }],
          },
          isError: false,
        },
      },
    }
    const artifact = await runEvalTrial(
      entry,
      1,
      options(await directory()),
      snapshot,
      {
        planning: (_s, _turn, id) =>
          scripted(
            () => call("periplus_get_journey", { journeyId: id }),
            () => call("periplus_search_place", placeArgs),
            (ctx) => {
              expect(lastTool(ctx).status).toBe("not_found")
              return call("periplus_search_place", placeArgs)
            },
            () => call("periplus_plan_route", routeArgs),
            (ctx) => {
              expect(lastTool(ctx).code).toBe("TOOL_TIMEOUT")
              return call("periplus_plan_route", routeArgs)
            },
            () => call("periplus_search_flights", flightArgs),
            (ctx) => {
              expect(lastTool(ctx)).toMatchObject({
                scheduleSource: "estimated",
                flights: [],
              })
              return batch(id, 1, [add("Garden")])
            },
            (ctx) => {
              expect(lastTool(ctx).code).toBe("REVISION_CONFLICT")
              return call("periplus_get_journey", { journeyId: id })
            },
            (ctx) => batch(id, lastTool(ctx).journey.revision, [add("Garden")]),
            () => say("已保存计划；航班仅有估算，没有实时班次。")
          ),
      }
    )
    expect(artifact.errors).toEqual([])
    expect(artifact.faults).toHaveLength(4)
    expect(artifact.run.finalJourney?.revision).toBe(3)
    expect(artifact.run.finalJourney?.events).toHaveLength(1)
    expect(
      artifact.run.turns[0].toolTraces.filter((t) => t.isError)
    ).toHaveLength(2)
    expect(
      await prisma.journey.count({
        where: { id: artifact.run.finalJourney!.id },
      })
    ).toBe(1)
  })

  it("writes validated reports, transcripts and comparisons for repeated concurrent multi-turn trials", async () => {
    const dir = await directory(),
      entry = scenario()
    entry.turns.push({
      turnIndex: 2,
      userPrompt: "再问一次",
      simulatedFaults: [],
    })
    const suite = join(dir, "custom.json")
    await writeFile(
      suite,
      JSON.stringify({
        version: "test",
        suiteName: "holdout",
        scenarios: [entry],
      })
    )
    const first = await runEvalSuite({
      ...options(join(dir, "first")),
      suite,
      k: 3,
      concurrency: 2,
    })
    expect(first.summary.totalTrials).toBe(3)
    expect(first.geoMode).toBe("scripted_ci")
    expect(
      evalRunReportSchema.parse(
        JSON.parse(await readFile(join(dir, "first/report.json"), "utf8"))
      )
    ).toEqual(first)
    const artifact = JSON.parse(
      await readFile(join(dir, "first/cases/runner-contract-k2.json"), "utf8")
    )
    expect(artifact.run.turns).toHaveLength(2)
    expect(artifact.run.turns[0].toolTraces[0].toolName).toBe(
      "periplus_get_journey"
    )
    const second = await runEvalSuite({
      ...options(join(dir, "first")),
      suite,
      compare: join(dir, "first/report.json"),
    })
    expect(await readFile(join(dir, "first/diff.md"), "utf8")).toContain(
      `${first.runId} -> ${second.runId}`
    )
    const failing = await runEvalTrial(
      entry,
      1,
      options(dir),
      { version: 1, entries: {} },
      {
        planning: (_s, _t, id) =>
          scripted(
            () => call("periplus_get_journey", { journeyId: id }),
            () => call("periplus_search_place", { query: "Missing" })
          ),
      }
    )
    expect(
      failing.errors.some((error) =>
        error.message.includes("GEO_SNAPSHOT_MISS")
      )
    ).toBe(true)
    expect(failing.grade.overallPassed).toBe(false)
    expect(
      await prisma.journey.count({
        where: { id: failing.run.finalJourney!.id },
      })
    ).toBe(1)
  })

  it("validates CLI options and records Judge parse failures instead of silently omitting them", async () => {
    expect(parseRunnerOptions(["--k", "2", "--cases", "a,b"])?.cases).toEqual([
      "a",
      "b",
    ])
    expect(() => parseRunnerOptions(["--concurrency", "0"])).toThrow()
    expect(parseRunnerOptions(["--help"])).toBeNull()
    expect(() =>
      requireDisposableDatabase("postgresql://user@127.0.0.1:5432/eval")
    ).not.toThrow()
    expect(() =>
      requireDisposableDatabase("postgresql://user@database.example/eval")
    ).toThrow("disposable database")
    for (const key of ["PROVIDER", "MODEL", "API_KEY", "BASE_URL"])
      vi.stubEnv(`PERIPLUS_EVAL_JUDGE_${key}`, "")
    expect(() => judgeModel()).toThrow("Independent Judge")
    vi.stubEnv("PERIPLUS_AGENT_API_KEY", "test-key")
    expect(judgeModel(true).sameModelJudge).toBe(true)
    const artifact = await runEvalTrial(
      scenario(),
      1,
      { ...options(await directory()), judge: "live" },
      { version: 1, entries: {} },
      {
        judge: { ...scripted(() => say("invalid JSON")), sameModelJudge: true },
      }
    )
    expect(artifact.errors[0].phase).toBe("judge")
    expect(artifact.grade.judge).toBeUndefined()
    expect(artifact.grade.overallPassed).toBe(false)
    const score = await judgeEvalRun(
      scenario(),
      artifact.run,
      scripted(() =>
        say(
          '{"practicality":3,"personaFit":4,"clarificationDiscipline":5,"rationale":"Adequate"}'
        )
      )
    )
    expect(score.average).toBe(4)
  })
})
