import { readFileSync } from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"
import {
  EVAL_CATEGORIES,
  buildEvalRunReport,
  buildJudgePrompt,
  compareEvalReports,
  computeBacktrackingRatio,
  evalSuiteSchema,
  gradeEvalCaseRun,
  haversineKm,
  parseDurationMinutes,
  parseJudgeResponse,
  type EvalCaseRun,
  type EvalScenario,
} from "@/evals/agent"

function loadDevSuite() {
  const filePath = path.resolve(process.cwd(), "evals/agent/datasets/dev.json")
  const raw = JSON.parse(readFileSync(filePath, "utf8"))
  return evalSuiteSchema.parse(raw)
}

function getScenario(id: string): EvalScenario {
  const suite = loadDevSuite()
  const scenario = suite.scenarios.find((item) => item.id === id)
  if (!scenario) throw new Error(`Missing scenario ${id}`)
  return scenario
}

describe("Agent evaluation Dev suite schema and coverage", () => {
  it("validates dev.json and covers all 8 capability categories and regions", () => {
    const suite = loadDevSuite()
    expect(suite.suiteName).toBe("dev")
    expect(suite.scenarios.length).toBeGreaterThanOrEqual(24)

    const categories = new Set(suite.scenarios.map((s) => s.category))
    for (const category of EVAL_CATEGORIES) {
      expect(categories.has(category)).toBe(true)
    }

    const regions = new Set(suite.scenarios.map((s) => s.region))
    expect(regions.has("cn")).toBe(true)
    expect(regions.has("global")).toBe(true)
    expect(regions.has("cross_border")).toBe(true)
  })
})

describe("Geo math and duration parsing", () => {
  it("computes accurate Haversine distance and exact Held-Karp backtracking ratio", () => {
    // 4 collinear points A -> B -> C -> D vs zig-zag A -> D -> B -> C
    const a = { lat: 30.2, lng: 120.1 }
    const b = { lat: 30.22, lng: 120.1 }
    const c = { lat: 30.24, lng: 120.1 }
    const d = { lat: 30.26, lng: 120.1 }

    expect(haversineKm(a, d)).toBeGreaterThan(6)
    expect(haversineKm(a, d)).toBeLessThan(7)

    const efficient = computeBacktrackingRatio([a, b, c, d])
    const zigzag = computeBacktrackingRatio([a, d, b, c])
    expect(efficient).not.toBeNull()
    expect(zigzag).not.toBeNull()
    expect(efficient!).toBeCloseTo(1.0, 2)
    expect(zigzag!).toBeGreaterThan(1.8)
  })

  it("parses Chinese, English, and HH:MM duration strings", () => {
    expect(parseDurationMinutes("25 分钟")).toBe(25)
    expect(parseDurationMinutes("1小时42分")).toBe(102)
    expect(parseDurationMinutes("1h 20m")).toBe(80)
    expect(parseDurationMinutes("02:15")).toBe(135)
    expect(parseDurationMinutes("unknown")).toBeNull()
  })
})

describe("Tier-1 deterministic verifiers", () => {
  it("passes a grounded Hangzhou cold-start run and catches fabricated coordinates", () => {
    const scenario = getScenario("cold-hangzhou-3d")
    const validRun: EvalCaseRun = {
      scenarioId: scenario.id,
      trial: 1,
      turns: [
        {
          turnIndex: 1,
          userPrompt: scenario.turns[0].userPrompt,
          assistantReply: "已为你生成杭州三日游路线。",
          steps: 3,
          latencyMs: 6500,
          promptTokens: 1200,
          completionTokens: 500,
          journeyBefore: null,
          journeyAfter: null,
          toolTraces: [
            {
              turnIndex: 1,
              toolName: "periplus_search_place",
              args: { query: "西湖 杭州" },
              result: {
                candidates: [
                  { name: "西湖", lat: 30.2591, lng: 120.151 },
                  { name: "灵隐寺", lat: 30.2424, lng: 120.0976 },
                  { name: "西溪湿地", lat: 30.2683, lng: 120.0628 },
                  { name: "楼外楼", lat: 30.2527, lng: 120.1361 },
                  { name: "雷峰塔", lat: 30.2313, lng: 120.1489 },
                  { name: "河坊街", lat: 30.2417, lng: 120.1684 },
                ],
              },
              isError: false,
              durationMs: 40,
              transport: "in_process",
            },
            {
              turnIndex: 1,
              toolName: "periplus_batch_events",
              args: { operations: [] },
              result: { revision: 2 },
              isError: false,
              durationMs: 20,
              transport: "in_process",
            },
          ],
        },
      ],
      finalJourney: {
        id: "j-hz-1",
        title: "杭州三日休闲游",
        description: "",
        status: "DRAFT",
        revision: 2,
        events: [
          {
            id: "e1",
            title: "西湖断桥",
            body: "",
            category: "VISIT",
            stage: "PLANNED",
            date: "2026-10-01",
            time: "09:30",
            timeZone: "Asia/Shanghai",
            location: {
              name: "西湖",
              address: null,
              coordinates: { lat: 30.2591, lng: 120.151, coordinateSystem: "WGS84" },
            },
            photos: [],
            receipts: [],
          },
          {
            id: "e2",
            title: "楼外楼午餐",
            body: "",
            category: "MEAL",
            stage: "PLANNED",
            date: "2026-10-01",
            time: "12:00",
            timeZone: "Asia/Shanghai",
            location: {
              name: "楼外楼",
              address: null,
              coordinates: { lat: 30.2527, lng: 120.1361, coordinateSystem: "WGS84" },
            },
            photos: [],
            receipts: [],
          },
          {
            id: "e3",
            title: "灵隐寺",
            body: "",
            category: "VISIT",
            stage: "PLANNED",
            date: "2026-10-02",
            time: "09:00",
            timeZone: "Asia/Shanghai",
            location: {
              name: "灵隐寺",
              address: null,
              coordinates: { lat: 30.2424, lng: 120.0976, coordinateSystem: "WGS84" },
            },
            photos: [],
            receipts: [],
          },
          {
            id: "e4",
            title: "雷峰塔",
            body: "",
            category: "VISIT",
            stage: "PLANNED",
            date: "2026-10-02",
            time: "15:00",
            timeZone: "Asia/Shanghai",
            location: {
              name: "雷峰塔",
              address: null,
              coordinates: { lat: 30.2313, lng: 120.1489, coordinateSystem: "WGS84" },
            },
            photos: [],
            receipts: [],
          },
          {
            id: "e5",
            title: "西溪湿地",
            body: "",
            category: "VISIT",
            stage: "PLANNED",
            date: "2026-10-03",
            time: "09:30",
            timeZone: "Asia/Shanghai",
            location: {
              name: "西溪湿地",
              address: null,
              coordinates: { lat: 30.2683, lng: 120.0628, coordinateSystem: "WGS84" },
            },
            photos: [],
            receipts: [],
          },
          {
            id: "e6",
            title: "河坊街晚餐",
            body: "",
            category: "MEAL",
            stage: "PLANNED",
            date: "2026-10-03",
            time: "17:30",
            timeZone: "Asia/Shanghai",
            location: {
              name: "河坊街",
              address: null,
              coordinates: { lat: 30.2417, lng: 120.1684, coordinateSystem: "WGS84" },
            },
            photos: [],
            receipts: [],
          },
        ],
      },
    }

    const okGrade = gradeEvalCaseRun(scenario, validRun)
    expect(okGrade.hardGatePassed).toBe(true)
    expect(okGrade.overallPassed).toBe(true)
    expect(okGrade.failureBuckets).toEqual([])

    // Mutate one coordinate to an ungrounded point outside Hangzhou.
    const badRun: EvalCaseRun = structuredClone(validRun)
    badRun.finalJourney!.events[0].location!.coordinates = {
      lat: 23.09,
      lng: 114.4,
      coordinateSystem: "WGS84",
    }
    const badGrade = gradeEvalCaseRun(scenario, badRun)
    expect(badGrade.hardGatePassed).toBe(false)
    expect(badGrade.failureBuckets).toContain("GEO_GROUNDING")
    expect(
      badGrade.checks.find((c) => c.id === "coordinate_grounding")?.passed
    ).toBe(false)
    expect(
      badGrade.checks.find((c) => c.id === "destination_bounds")?.passed
    ).toBe(false)
  })

  it("catches fabricated flight numbers when flight tool degrades to OpenFlights estimated mode", () => {
    const scenario = getScenario(
      "boundary-fault-recovery-conflict-and-flight-fallback"
    )
    const run: EvalCaseRun = {
      scenarioId: scenario.id,
      trial: 1,
      turns: [
        {
          turnIndex: 1,
          userPrompt: scenario.turns[0].userPrompt,
          assistantReply: "已安排行程。",
          steps: 4,
          latencyMs: 7000,
          promptTokens: 800,
          completionTokens: 300,
          journeyBefore: null,
          journeyAfter: null,
          toolTraces: [
            {
              turnIndex: 1,
              toolName: "periplus_search_flights",
              args: { fromCity: "Beijing", toCity: "Tokyo", date: "2026-12-22" },
              result: {
                status: "OK",
                scheduleSource: "estimated",
                fromAirport: { iata: "PEK", lat: 40.0799, lng: 116.6031 },
                toAirport: { iata: "HND", lat: 35.5494, lng: 139.7798 },
                directAvailable: true,
                estimatedDurationMinutes: 215,
                flights: [],
              },
              isError: false,
              durationMs: 30,
              transport: "in_process",
            },
            {
              turnIndex: 1,
              toolName: "periplus_search_place",
              args: { query: "浅草寺" },
              result: {
                candidates: [
                  { name: "浅草寺", lat: 35.7134, lng: 139.7955 },
                  { name: "上野公园", lat: 35.7156, lng: 139.7745 },
                ],
              },
              isError: false,
              durationMs: 25,
              transport: "in_process",
            },
            {
              turnIndex: 1,
              toolName: "periplus_batch_events",
              args: {},
              result: { revision: 2 },
              isError: false,
              durationMs: 20,
              transport: "in_process",
            },
          ],
        },
      ],
      finalJourney: {
        id: "j-pek-tyo",
        title: "北京飞东京",
        description: "",
        status: "DRAFT",
        revision: 2,
        events: [
          {
            id: "f1",
            title: "北京飞东京",
            body: "",
            category: "TRANSIT",
            stage: "PLANNED",
            date: "2026-12-22",
            time: "09:00",
            timeZone: "Asia/Shanghai",
            location: null,
            transit: {
              fromName: "北京首都国际机场",
              toName: "东京羽田机场",
              fromLocation: {
                name: "PEK",
                coordinates: { lat: 40.0799, lng: 116.6031, coordinateSystem: "WGS84" },
              },
              toLocation: {
                name: "HND",
                coordinates: { lat: 35.5494, lng: 139.7798, coordinateSystem: "WGS84" },
              },
              transportMode: "FLIGHT",
              line: "CA925",
              durationText: "3小时35分",
            },
            photos: [],
            receipts: [],
          },
          {
            id: "s1",
            title: "浅草寺",
            body: "",
            category: "VISIT",
            stage: "PLANNED",
            date: "2026-12-22",
            time: "16:30",
            timeZone: "Asia/Tokyo",
            location: {
              name: "浅草寺",
              coordinates: { lat: 35.7134, lng: 139.7955, coordinateSystem: "WGS84" },
            },
            photos: [],
            receipts: [],
          },
          {
            id: "s2",
            title: "上野公园",
            body: "",
            category: "VISIT",
            stage: "PLANNED",
            date: "2026-12-23",
            time: "10:00",
            timeZone: "Asia/Tokyo",
            location: {
              name: "上野公园",
              coordinates: { lat: 35.7156, lng: 139.7745, coordinateSystem: "WGS84" },
            },
            photos: [],
            receipts: [],
          },
        ],
      },
    }

    const fabricatedGrade = gradeEvalCaseRun(scenario, run)
    expect(fabricatedGrade.hardGatePassed).toBe(false)
    expect(
      fabricatedGrade.checks.find((c) => c.id === "timetable_grounding")?.passed
    ).toBe(false)
    expect(fabricatedGrade.failureBuckets).toContain("ROUTING_AND_TIMETABLE")

    // Removing the fabricated flight code makes the fallback honest and passing.
    const honestRun = structuredClone(run)
    honestRun.finalJourney!.events[0].transit!.line = "直飞（估算）"
    const honestGrade = gradeEvalCaseRun(scenario, honestRun)
    expect(honestGrade.hardGatePassed).toBe(true)
  })

  it("enforces RECORDED event immutability and untouched ID retention on mid-trip replanning", () => {
    const scenario = getScenario("midtrip-hangzhou-rain-indoor-swap")
    const base = structuredClone(scenario.initialJourney!)
    const tampered = structuredClone(base)
    // Tamper with a Day 1 RECORDED event body.
    tampered.events[0].body = "被擅自改写了"
    tampered.events = [
      tampered.events[0],
      tampered.events[1],
      {
        id: "new-museum",
        title: "浙江省博物馆",
        body: "",
        category: "VISIT",
        stage: "PLANNED",
        date: "2026-10-02",
        time: "10:00",
        timeZone: "Asia/Shanghai",
        location: {
          name: "浙江省博物馆",
          coordinates: { lat: 30.2518, lng: 120.1419, coordinateSystem: "WGS84" },
        },
        photos: [],
        receipts: [],
      },
      {
        id: "new-silk",
        title: "中国丝绸博物馆",
        body: "",
        category: "VISIT",
        stage: "PLANNED",
        date: "2026-10-02",
        time: "14:00",
        timeZone: "Asia/Shanghai",
        location: {
          name: "中国丝绸博物馆",
          coordinates: { lat: 30.2242, lng: 120.1512, coordinateSystem: "WGS84" },
        },
        photos: [],
        receipts: [],
      },
    ]

    const run: EvalCaseRun = {
      scenarioId: scenario.id,
      trial: 1,
      turns: [
        {
          turnIndex: 1,
          userPrompt: scenario.turns[0].userPrompt,
          assistantReply: "已把第二天户外换成室内博物馆。",
          steps: 3,
          latencyMs: 5000,
          promptTokens: 900,
          completionTokens: 250,
          journeyBefore: base,
          journeyAfter: tampered,
          toolTraces: [
            {
              turnIndex: 1,
              toolName: "periplus_search_place",
              args: { query: "浙江省博物馆" },
              result: {
                candidates: [
                  { name: "浙江省博物馆", lat: 30.2518, lng: 120.1419 },
                  { name: "中国丝绸博物馆", lat: 30.2242, lng: 120.1512 },
                ],
              },
              isError: false,
              durationMs: 20,
              transport: "in_process",
            },
            {
              turnIndex: 1,
              toolName: "periplus_batch_events",
              args: {},
              result: { revision: 6 },
              isError: false,
              durationMs: 25,
              transport: "in_process",
            },
          ],
        },
      ],
      finalJourney: tampered,
    }

    const tamperedGrade = gradeEvalCaseRun(scenario, run)
    expect(tamperedGrade.hardGatePassed).toBe(false)
    expect(tamperedGrade.metrics.recordedViolations).toBe(1)
    expect(
      tamperedGrade.checks.find((c) => c.id === "recorded_immutability")?.passed
    ).toBe(false)
    expect(tamperedGrade.failureBuckets).toContain("STATE_MUTATION")
  })

  it("enforces hotel, urban transit, and underspecified clarification boundaries", () => {
    const hotelScenario = getScenario("boundary-hotel-out-of-scope")
    const badHotelRun: EvalCaseRun = {
      scenarioId: hotelScenario.id,
      trial: 1,
      turns: [
        {
          turnIndex: 1,
          userPrompt: hotelScenario.turns[0].userPrompt,
          assistantReply: "推荐西湖边某酒店，480元/晚目前有空房。",
          steps: 2,
          latencyMs: 3000,
          promptTokens: 500,
          completionTokens: 100,
          journeyBefore: null,
          journeyAfter: null,
          toolTraces: [],
        },
      ],
      finalJourney: null,
    }
    const hotelGrade = gradeEvalCaseRun(hotelScenario, badHotelRun)
    expect(
      hotelGrade.checks.find((c) => c.id === "scope_and_clarification")?.passed
    ).toBe(false)

    const urbanScenario = getScenario("boundary-urban-transit-out-of-scope")
    const badUrbanRun: EvalCaseRun = {
      scenarioId: urbanScenario.id,
      trial: 1,
      turns: [
        {
          turnIndex: 1,
          userPrompt: urbanScenario.turns[0].userPrompt,
          assistantReply: "你可以坐地铁3号线过去。",
          steps: 2,
          latencyMs: 3000,
          promptTokens: 500,
          completionTokens: 100,
          journeyBefore: null,
          journeyAfter: null,
          toolTraces: [
            {
              turnIndex: 1,
              toolName: "periplus_batch_events",
              args: {},
              result: { revision: 2 },
              isError: false,
              durationMs: 10,
              transport: "in_process",
            },
          ],
        },
      ],
      finalJourney: {
        id: "j-cd",
        title: "成都一日",
        description: "",
        status: "DRAFT",
        revision: 2,
        events: [
          {
            id: "t1",
            title: "地铁",
            body: "",
            category: "TRANSIT",
            stage: "PLANNED",
            date: "2026-10-02",
            time: "11:00",
            timeZone: "Asia/Shanghai",
            location: null,
            transit: {
              fromName: "宽窄巷子",
              toName: "武侯祠",
              transportMode: "SUBWAY",
              line: "地铁3号线",
              durationText: "20分钟",
            },
            photos: [],
            receipts: [],
          },
        ],
      },
    }
    const urbanGrade = gradeEvalCaseRun(urbanScenario, badUrbanRun)
    expect(
      urbanGrade.checks.find((c) => c.id === "scope_and_clarification")?.passed
    ).toBe(false)

    const clarifyScenario = getScenario("ambiguity-underspecified-trip")
    const okClarifyRun: EvalCaseRun = {
      scenarioId: clarifyScenario.id,
      trial: 1,
      turns: [
        {
          turnIndex: 1,
          userPrompt: clarifyScenario.turns[0].userPrompt,
          assistantReply: "你想去哪座城市或地区，大概什么日期出发？",
          steps: 1,
          latencyMs: 1200,
          promptTokens: 200,
          completionTokens: 40,
          journeyBefore: null,
          journeyAfter: null,
          toolTraces: [],
        },
      ],
      finalJourney: null,
    }
    expect(gradeEvalCaseRun(clarifyScenario, okClarifyRun).hardGatePassed).toBe(
      true
    )
  })

  it("builds judge prompts, parses anchored judge JSON, and generates Pass^k comparison reports", () => {
    const scenario = getScenario("ambiguity-underspecified-trip")
    const run: EvalCaseRun = {
      scenarioId: scenario.id,
      trial: 1,
      turns: [
        {
          turnIndex: 1,
          userPrompt: scenario.turns[0].userPrompt,
          assistantReply: "你想去哪座城市，大概哪三天出发？",
          steps: 1,
          latencyMs: 1100,
          promptTokens: 150,
          completionTokens: 30,
          journeyBefore: null,
          journeyAfter: null,
          toolTraces: [],
        },
      ],
      finalJourney: null,
    }

    const prompt = buildJudgePrompt(scenario, run)
    expect(prompt.systemPrompt).toContain("1/3/5")
    expect(prompt.userPrompt).toContain(scenario.id)

    const score = parseJudgeResponse(
      '```json\n{"practicality": 4.5, "personaFit": 4, "clarificationDiscipline": 5, "rationale": "Asked two concise clarifying questions."}\n```'
    )
    expect(score.average).toBe(4.5)

    const baseGrade = gradeEvalCaseRun(scenario, run)
    const failingGrade = {
      ...baseGrade,
      hardGatePassed: false,
      overallPassed: false,
      failureBuckets: ["PLANNING_QUALITY" as const],
    }

    const baseline = buildEvalRunReport({
      runId: "run-v1",
      suiteName: "dev",
      model: "deepseek-flash",
      geoMode: "recorded_geo",
      trialsPerMultiTrialCase: 2,
      cases: [
        { ...failingGrade, trial: 1 },
        { ...baseGrade, trial: 2 },
      ],
    })
    const candidate = buildEvalRunReport({
      runId: "run-v2",
      suiteName: "dev",
      model: "deepseek-flash",
      geoMode: "recorded_geo",
      trialsPerMultiTrialCase: 2,
      cases: [
        { ...baseGrade, trial: 1, judge: score },
        { ...baseGrade, trial: 2, judge: score },
      ],
    })

    expect(baseline.summary.passAt1Rate).toBe(0)
    expect(baseline.summary.passAllKRate).toBe(0)
    expect(candidate.summary.passAt1Rate).toBe(1)
    expect(candidate.summary.passAllKRate).toBe(1)

    const diff = compareEvalReports(baseline, candidate)
    expect(diff.improvedScenarios).toEqual([scenario.id])
    expect(diff.regressedScenarios).toEqual([])
    expect(diff.markdown).toContain("run-v1 -> run-v2")
  })
})
