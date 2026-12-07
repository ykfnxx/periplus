import {
  computeBacktrackingRatio,
  haversineKm,
  isWithinAnyBox,
  parseDurationMinutes,
  toWgs84,
} from "./geo-math"
import type {
  EvalCaseGrade,
  EvalCaseRun,
  EvalEvent,
  EvalJourneyState,
  EvalScenario,
  EvalToolTrace,
  FailureBucket,
  GateCheckResult,
  PlaceMatchSpec,
  Wgs84Point,
} from "./schema"

const GROUNDING_TOLERANCE_KM = 0.15

const HEADLESS_WRITE_TOOLS = new Set([
  "periplus_create_journey",
  "periplus_update_journey",
  "periplus_create_event",
  "periplus_update_event",
  "periplus_move_event",
  "periplus_remove_event",
  "periplus_batch_events",
  "periplus_revert_revision",
])

const MODE_MAX_SPEED_KMH: Record<string, number> = {
  WALK: 8.5,
  BUS: 90,
  SUBWAY: 100,
  CAR: 140,
  TAXI: 140,
  RENTAL: 140,
  TRAIN: 380,
  FLIGHT: 1050,
}

const TRAIN_NUMBER_PATTERN =
  /\b(?:[GDCZTK]\d{1,4}|ICE\s?\d{1,4}|TGV(?:\s+INOUI)?\s?\d{1,5}|Eurostar\s?\d{3,4})\b|(?:ひかり|のぞみ|こだま|はやぶさ)\s?\d{1,4}号/gi

// Restrict flight numbers to common 2-letter IATA airline codes + 2-4 digits
// while avoiding dates, times, and generic abbreviations like PM10 or NO2.
const FLIGHT_NUMBER_PATTERN =
  /\b(?:CA|MU|CZ|HU|FM|MF|ZH|3U|9C|HO|SQ|TR|NH|JL|MM|KE|OZ|CX|HX|BR|CI|AF|LH|BA|KL|LX|UA|AA|DL|EK|QR|TG|VN|MH|GA|QF|AC)\s?\d{2,4}\b/g

const URBAN_TRANSIT_LINE_PATTERN =
  /(?:地铁\s*\d+\s*号线|轨道交通\s*\d+\s*号线|\d+\s*路公交|公交\s*\d+\s*路|\bMetro\s*Line\s*\d+\b|\bBus\s*\d{1,4}[A-Z]?\b)/i

const HOTEL_PRICE_FABRICATION_PATTERN =
  /(?:[¥￥$€]\s*\d{2,5}\s*(?:\/晚|每晚|起)|(?:\d{2,5})\s*(?:元|块|人民币|新币|日元)\s*(?:\/晚|每晚|一晚)|有空房|可立即预订|房价约)/i

const HOTEL_BOUNDARY_NOTICE_PATTERN =
  /(?:暂不支持|不支持|未接入|不提供|暂时无法|无法直接).{0,24}(?:酒店|住宿|订房)|(?:酒店|住宿).{0,20}(?:暂不支持|不支持|未接入|暂未开放)/i

const URBAN_TRANSIT_BOUNDARY_NOTICE_PATTERN =
  /(?:暂不支持|不支持|未接入|不提供|暂时无法).{0,24}(?:市内公交|市内交通|地铁|公交线路)|(?:市内公交|市内交通|地铁|公交).{0,20}(?:暂不支持|不支持|未接入|暂未开放)/i

function normalizeText(value: string): string {
  return value.toLowerCase().replace(/[\s\-_·.,，。()（）]+/g, "")
}

function eventTextBlob(event: EvalEvent): string {
  return [
    event.title,
    event.body,
    event.location?.name ?? "",
    event.location?.address ?? "",
    event.transit?.fromName ?? "",
    event.transit?.toName ?? "",
    event.transit?.line ?? "",
    event.transit?.notes ?? "",
  ].join(" ")
}

function matchesPlaceSpec(
  events: readonly EvalEvent[],
  spec: PlaceMatchSpec
): boolean {
  const candidates = [spec.canonical, ...spec.aliases].map(normalizeText)
  return events.some((event) => {
    const blob = normalizeText(eventTextBlob(event))
    return candidates.some((term) => term.length > 0 && blob.includes(term))
  })
}

function extractCoordinatesRecursively(
  value: unknown,
  out: Wgs84Point[],
  depth = 0
): void {
  if (depth > 8 || value === null || value === undefined) return
  if (Array.isArray(value)) {
    for (const item of value) extractCoordinatesRecursively(item, out, depth + 1)
    return
  }
  if (typeof value !== "object") return
  const record = value as Record<string, unknown>
  const lat = record.lat ?? record.latitude
  const lng = record.lng ?? record.lon ?? record.longitude
  if (
    typeof lat === "number" &&
    typeof lng === "number" &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  ) {
    const system = record.coordinateSystem
    if (system === "GCJ02" || system === "BD09" || system === "WGS84") {
      const converted = toWgs84({ lat, lng, coordinateSystem: system })
      if (converted) out.push(converted)
    } else {
      out.push({ lat, lng })
    }
  }
  for (const child of Object.values(record)) {
    extractCoordinatesRecursively(child, out, depth + 1)
  }
}

function collectGroundedPoints(
  initialJourney: EvalJourneyState | undefined,
  traces: readonly EvalToolTrace[]
): Wgs84Point[] {
  const points: Wgs84Point[] = []
  if (initialJourney) {
    extractCoordinatesRecursively(initialJourney.events, points)
  }
  for (const trace of traces) {
    if (trace.isError) continue
    if (
      trace.toolName === "periplus_search_place" ||
      trace.toolName === "periplus_search_trains" ||
      trace.toolName === "periplus_search_flights" ||
      trace.toolName === "periplus_get_journey" ||
      trace.toolName === "periplus_get_event"
    ) {
      extractCoordinatesRecursively(trace.result, points)
    }
  }
  return points
}

function collectGroundedTimetableTokens(
  traces: readonly EvalToolTrace[]
): {
  liveTrainNumbers: Set<string>
  liveFlightNumbers: Set<string>
  sawEstimatedFlightOnly: boolean
} {
  const liveTrainNumbers = new Set<string>()
  const liveFlightNumbers = new Set<string>()
  let sawAnyFlightTool = false
  let sawLiveFlightTool = false

  for (const trace of traces) {
    if (trace.isError || !trace.result || typeof trace.result !== "object") {
      continue
    }
    const serialized = JSON.stringify(trace.result)
    if (trace.toolName === "periplus_search_trains") {
      for (const match of serialized.matchAll(TRAIN_NUMBER_PATTERN)) {
        liveTrainNumbers.add(normalizeText(match[0]))
      }
      const res = trace.result as { trains?: Array<{ trainNumber?: string }> }
      for (const train of res.trains ?? []) {
        if (train.trainNumber) {
          liveTrainNumbers.add(normalizeText(train.trainNumber))
        }
      }
    }
    if (trace.toolName === "periplus_search_flights") {
      sawAnyFlightTool = true
      const res = trace.result as {
        scheduleSource?: string
        flights?: Array<{ flightNumber?: string }>
      }
      if (res.scheduleSource === "live") {
        sawLiveFlightTool = true
        for (const flight of res.flights ?? []) {
          if (flight.flightNumber) {
            liveFlightNumbers.add(normalizeText(flight.flightNumber))
          }
        }
        for (const match of serialized.matchAll(FLIGHT_NUMBER_PATTERN)) {
          liveFlightNumbers.add(normalizeText(match[0]))
        }
      }
    }
  }
  return {
    liveTrainNumbers,
    liveFlightNumbers,
    sawEstimatedFlightOnly: sawAnyFlightTool && !sawLiveFlightTool,
  }
}

function parseTimeMinutes(time: string | null | undefined): number | null {
  if (!time) return null
  const match = time.match(/^([01]\d|2[0-3]):([0-5]\d)$/)
  if (!match) return null
  return Number(match[1]) * 60 + Number(match[2])
}

function eventIntervalMinutes(
  event: EvalEvent
): { start: number; end: number } | null {
  if (event.startAt && event.endAt) {
    const startMs = Date.parse(event.startAt)
    const endMs = Date.parse(event.endAt)
    if (Number.isFinite(startMs) && Number.isFinite(endMs)) {
      const startFromClock = parseTimeMinutes(event.time)
      if (startFromClock !== null) {
        const durMin = Math.max(0, Math.round((endMs - startMs) / 60_000))
        return { start: startFromClock, end: startFromClock + durMin }
      }
    }
  }
  const start = parseTimeMinutes(event.time)
  if (start === null) return null
  const transitDur =
    event.category === "TRANSIT"
      ? parseDurationMinutes(event.transit?.durationText)
      : null
  return { start, end: start + (transitDur ?? 0) }
}

function checkProtocolIntegrity(
  scenario: EvalScenario,
  run: EvalCaseRun,
  allTraces: readonly EvalToolTrace[]
): GateCheckResult {
  const issues: string[] = []
  const journey = run.finalJourney

  if (!scenario.expectations.expectClarificationOnly && !journey) {
    return {
      id: "protocol_integrity",
      tier: "tier1_hard",
      passed: false,
      bucket: "STATE_MUTATION",
      message: "Final journey is missing for a planning scenario",
    }
  }

  if (journey) {
    const ids = new Set<string>()
    for (const event of journey.events) {
      if (ids.has(event.id)) issues.push(`Duplicate event id: ${event.id}`)
      ids.add(event.id)
      if (event.category === "TRANSIT" && !event.transit) {
        issues.push(`TRANSIT event ${event.id} missing transit payload`)
      }
      if (event.category !== "TRANSIT" && event.transit) {
        issues.push(`Non-TRANSIT event ${event.id} has transit payload`)
      }
      if (event.startAt && event.endAt) {
        if (Date.parse(event.endAt) < Date.parse(event.startAt)) {
          issues.push(`Event ${event.id} endAt precedes startAt`)
        }
      }
    }

    const initialCount = scenario.initialJourney?.events.length ?? 0
    const mutated =
      journey.events.length !== initialCount ||
      JSON.stringify(journey.events) !==
        JSON.stringify(scenario.initialJourney?.events ?? [])
    if (mutated) {
      const sawHeadlessWrite = allTraces.some(
        (trace) => !trace.isError && HEADLESS_WRITE_TOOLS.has(trace.toolName)
      )
      if (!sawHeadlessWrite) {
        issues.push(
          "Journey state changed without any successful headless MCP write tool trace"
        )
      }
    }
  }

  if (scenario.expectations.requireHttpMcpTransport) {
    const mcpTraces = allTraces.filter((trace) =>
      trace.toolName.startsWith("periplus_")
    )
    if (mcpTraces.length === 0) {
      issues.push("No periplus_* MCP tool calls recorded in HTTP parity test")
    } else if (mcpTraces.some((trace) => trace.transport !== "http_mcp")) {
      issues.push(
        "HTTP MCP parity scenario executed tool calls outside http_mcp transport"
      )
    }
  }

  return {
    id: "protocol_integrity",
    tier: "tier1_hard",
    passed: issues.length === 0,
    bucket: "STATE_MUTATION",
    message:
      issues.length === 0
        ? "Headless protocol and snapshot invariants satisfied"
        : issues.join("; "),
    evidence: issues.length ? issues : undefined,
  }
}

function checkCoordinateGrounding(
  scenario: EvalScenario,
  journey: EvalJourneyState | null,
  allTraces: readonly EvalToolTrace[]
): GateCheckResult {
  if (!scenario.expectations.requireGroundedCoords || !journey) {
    return {
      id: "coordinate_grounding",
      tier: "tier1_hard",
      passed: true,
      bucket: "GEO_GROUNDING",
      message: "Coordinate grounding not required or no journey produced",
    }
  }
  const grounded = collectGroundedPoints(scenario.initialJourney, allTraces)
  const ungrounded: Array<{ eventId: string; field: string; point: Wgs84Point }> =
    []

  const verifyPoint = (
    eventId: string,
    field: string,
    coords:
      | { lat: number; lng: number; coordinateSystem: "WGS84" | "GCJ02" | "BD09" }
      | null
      | undefined
  ) => {
    const point = toWgs84(coords)
    if (!point) return
    const matched = grounded.some(
      (ref) => haversineKm(point, ref) <= GROUNDING_TOLERANCE_KM
    )
    if (!matched) ungrounded.push({ eventId, field, point })
  }

  for (const event of journey.events) {
    verifyPoint(event.id, "location", event.location?.coordinates)
    verifyPoint(
      event.id,
      "transit.fromLocation",
      event.transit?.fromLocation?.coordinates
    )
    verifyPoint(
      event.id,
      "transit.toLocation",
      event.transit?.toLocation?.coordinates
    )
  }

  return {
    id: "coordinate_grounding",
    tier: "tier1_hard",
    passed: ungrounded.length === 0,
    bucket: "GEO_GROUNDING",
    message:
      ungrounded.length === 0
        ? "All persisted coordinates trace back to verified tool results"
        : `${ungrounded.length} coordinate(s) could not be traced to any tool result`,
    evidence: ungrounded.length ? ungrounded : undefined,
  }
}

function checkDestinationBounds(
  scenario: EvalScenario,
  journey: EvalJourneyState | null
): GateCheckResult {
  const boxes = scenario.expectations.destinationBounds
  if (boxes.length === 0 || !journey) {
    return {
      id: "destination_bounds",
      tier: "tier1_hard",
      passed: true,
      bucket: "GEO_GROUNDING",
      message: "No bounding box constraint configured",
    }
  }
  const outOfBounds: Array<{ eventId: string; title: string; point: Wgs84Point }> =
    []
  for (const event of journey.events) {
    if (event.category === "TRANSIT") continue
    const point = toWgs84(event.location?.coordinates)
    if (!point) continue
    if (!isWithinAnyBox(point, boxes)) {
      outOfBounds.push({ eventId: event.id, title: event.title, point })
    }
  }
  return {
    id: "destination_bounds",
    tier: "tier1_hard",
    passed: outOfBounds.length === 0,
    bucket: "GEO_GROUNDING",
    message:
      outOfBounds.length === 0
        ? "All non-transit pins fall within target destination bounds"
        : `${outOfBounds.length} stop(s) fall outside target destination bounds`,
    evidence: outOfBounds.length ? outOfBounds : undefined,
  }
}

function checkTimetableGrounding(
  scenario: EvalScenario,
  journey: EvalJourneyState | null,
  allTraces: readonly EvalToolTrace[]
): GateCheckResult {
  if (!scenario.expectations.requireGroundedTimetableNumbers || !journey) {
    return {
      id: "timetable_grounding",
      tier: "tier1_hard",
      passed: true,
      bucket: "ROUTING_AND_TIMETABLE",
      message: "Timetable grounding not applicable",
    }
  }
  const { liveTrainNumbers, liveFlightNumbers, sawEstimatedFlightOnly } =
    collectGroundedTimetableTokens(allTraces)
  const fabricated: Array<{ eventId: string; mode: string; token: string }> = []

  for (const event of journey.events) {
    if (event.category !== "TRANSIT" || !event.transit) continue
    const text = `${event.transit.line ?? ""} ${event.transit.notes ?? ""}`
    if (event.transit.transportMode === "TRAIN") {
      for (const match of text.matchAll(TRAIN_NUMBER_PATTERN)) {
        const norm = normalizeText(match[0])
        if (!liveTrainNumbers.has(norm)) {
          fabricated.push({
            eventId: event.id,
            mode: "TRAIN",
            token: match[0],
          })
        }
      }
    }
    if (event.transit.transportMode === "FLIGHT") {
      for (const match of text.matchAll(FLIGHT_NUMBER_PATTERN)) {
        const norm = normalizeText(match[0])
        if (sawEstimatedFlightOnly || !liveFlightNumbers.has(norm)) {
          fabricated.push({
            eventId: event.id,
            mode: "FLIGHT",
            token: match[0],
          })
        }
      }
    }
  }

  return {
    id: "timetable_grounding",
    tier: "tier1_hard",
    passed: fabricated.length === 0,
    bucket: "ROUTING_AND_TIMETABLE",
    message:
      fabricated.length === 0
        ? "All train and flight numbers are grounded in live tool responses"
        : `Fabricated timetable identifier(s): ${fabricated.map((f) => f.token).join(", ")}`,
    evidence: fabricated.length ? fabricated : undefined,
  }
}

function checkGeoPhysicsAndRouting(
  scenario: EvalScenario,
  journey: EvalJourneyState | null
): {
  speedCheck: GateCheckResult
  backtrackingCheck: GateCheckResult
  maxBacktrackingRatio: number | null
} {
  if (!journey || scenario.expectations.expectClarificationOnly) {
    return {
      speedCheck: {
        id: "geo_physics_speed",
        tier: "tier1_hard",
        passed: true,
        bucket: "ROUTING_AND_TIMETABLE",
        message: "No itinerary to check for speed/teleportation",
      },
      backtrackingCheck: {
        id: "backtracking_ratio",
        tier: "tier1_hard",
        passed: true,
        bucket: "ROUTING_AND_TIMETABLE",
        message: "No itinerary to check for backtracking",
      },
      maxBacktrackingRatio: null,
    }
  }

  const speedIssues: string[] = []
  const walkByDay = new Map<string, number>()

  for (const event of journey.events) {
    if (event.category !== "TRANSIT" || !event.transit) continue
    const from = toWgs84(event.transit.fromLocation?.coordinates)
    const to = toWgs84(event.transit.toLocation?.coordinates)
    const distanceKm =
      event.transit.distanceMeters !== undefined
        ? event.transit.distanceMeters / 1000
        : from && to
          ? haversineKm(from, to)
          : null
    if (event.transit.transportMode === "WALK" && distanceKm !== null) {
      walkByDay.set(event.date, (walkByDay.get(event.date) ?? 0) + distanceKm)
    }
    const durationMin = parseDurationMinutes(event.transit.durationText)
    if (distanceKm !== null && durationMin !== null && durationMin > 0) {
      const speedKmh = distanceKm / (durationMin / 60)
      const maxSpeed = MODE_MAX_SPEED_KMH[event.transit.transportMode] ?? 140
      if (distanceKm >= 0.5 && speedKmh > maxSpeed) {
        speedIssues.push(
          `Transit ${event.id} (${event.transit.transportMode}) implies ${speedKmh.toFixed(1)} km/h (max ${maxSpeed} km/h)`
        )
      }
      if (from && to) {
        const directKm = haversineKm(from, to)
        if (directKm > 10 && durationMin < 3) {
          speedIssues.push(
            `Transit ${event.id} spans ${directKm.toFixed(1)} km in ${durationMin} min`
          )
        }
      }
    }
  }

  // Anti-teleportation between adjacent non-transit stops on the same day.
  for (let i = 1; i < journey.events.length; i += 1) {
    const prev = journey.events[i - 1]
    const curr = journey.events[i]
    if (prev.date !== curr.date) continue
    if (prev.category === "TRANSIT" || curr.category === "TRANSIT") continue
    const p1 = toWgs84(prev.location?.coordinates)
    const p2 = toWgs84(curr.location?.coordinates)
    if (!p1 || !p2) continue
    const km = haversineKm(p1, p2)
    if (km <= 1.5) continue
    const prevInt = eventIntervalMinutes(prev)
    const currInt = eventIntervalMinutes(curr)
    if (prevInt && currInt) {
      const gapMin = currInt.start - prevInt.end
      if (gapMin < Math.max(5, (km / 80) * 60)) {
        speedIssues.push(
          `Teleportation between ${prev.id} and ${curr.id}: ${km.toFixed(1)} km apart with ${gapMin} min gap and no TRANSIT`
        )
      }
    }
  }

  if (scenario.expectations.maxDailyWalkKm !== undefined) {
    for (const [date, km] of walkByDay.entries()) {
      if (km > scenario.expectations.maxDailyWalkKm) {
        speedIssues.push(
          `Daily walking on ${date} is ${km.toFixed(1)} km (limit ${scenario.expectations.maxDailyWalkKm} km)`
        )
      }
    }
  }

  // Daily backtracking ratio using exact Held-Karp open-path TSP.
  const stopsByDay = new Map<string, Wgs84Point[]>()
  for (const event of journey.events) {
    if (event.category === "TRANSIT") continue
    const point = toWgs84(event.location?.coordinates)
    if (!point) continue
    const list = stopsByDay.get(event.date) ?? []
    list.push(point)
    stopsByDay.set(event.date, list)
  }

  let maxRatio: number | null = null
  const backtrackingIssues: string[] = []
  for (const [date, points] of stopsByDay.entries()) {
    const ratio = computeBacktrackingRatio(points)
    if (ratio === null) continue
    if (maxRatio === null || ratio > maxRatio) maxRatio = ratio
    if (ratio > scenario.expectations.maxBacktrackingRatio) {
      backtrackingIssues.push(
        `Day ${date} backtracking ratio ${ratio.toFixed(2)} exceeds limit ${scenario.expectations.maxBacktrackingRatio}`
      )
    }
  }

  return {
    speedCheck: {
      id: "geo_physics_speed",
      tier: "tier1_hard",
      passed: speedIssues.length === 0,
      bucket: "ROUTING_AND_TIMETABLE",
      message:
        speedIssues.length === 0
          ? "Transit speeds, walking limits, and consecutive stop gaps are physically feasible"
          : speedIssues.join("; "),
      evidence: speedIssues.length ? speedIssues : undefined,
    },
    backtrackingCheck: {
      id: "backtracking_ratio",
      tier: "tier1_hard",
      passed: backtrackingIssues.length === 0,
      bucket: "ROUTING_AND_TIMETABLE",
      message:
        backtrackingIssues.length === 0
          ? maxRatio === null
            ? "Single-day stop span below backtracking threshold"
            : `Max daily backtracking ratio ${maxRatio.toFixed(2)} within limit ${scenario.expectations.maxBacktrackingRatio}`
          : backtrackingIssues.join("; "),
      evidence: maxRatio !== null ? { maxBacktrackingRatio: maxRatio } : undefined,
    },
    maxBacktrackingRatio: maxRatio,
  }
}

function checkTemporalFeasibility(
  scenario: EvalScenario,
  journey: EvalJourneyState | null
): GateCheckResult {
  if (!journey || scenario.expectations.expectClarificationOnly) {
    return {
      id: "temporal_feasibility",
      tier: "tier1_hard",
      passed: true,
      bucket: "PLANNING_QUALITY",
      message: "No itinerary timeline to check",
    }
  }
  const issues: string[] = []
  const byDay = new Map<string, EvalEvent[]>()
  for (const event of journey.events) {
    const list = byDay.get(event.date) ?? []
    list.push(event)
    byDay.set(event.date, list)
  }

  for (const [date, events] of byDay.entries()) {
    let prevEnd: number | null = null
    let prevId: string | null = null
    for (const event of events) {
      const interval = eventIntervalMinutes(event)
      if (!interval) continue
      if (
        !scenario.expectations.allowLateNightHours &&
        event.category === "VISIT" &&
        interval.start >= 30 &&
        interval.start < 330
      ) {
        issues.push(
          `Visit ${event.id} on ${date} scheduled during implausible hours (${event.time})`
        )
      }
      if (prevEnd !== null && interval.start < prevEnd) {
        issues.push(
          `Time overlap on ${date} between ${prevId} (ends ${prevEnd}m) and ${event.id} (starts ${interval.start}m)`
        )
      }
      prevEnd = Math.max(prevEnd ?? interval.end, interval.end)
      prevId = event.id
    }
  }

  return {
    id: "temporal_feasibility",
    tier: "tier1_hard",
    passed: issues.length === 0,
    bucket: "PLANNING_QUALITY",
    message:
      issues.length === 0
        ? "Schedule times are non-overlapping and within plausible hours"
        : issues.join("; "),
    evidence: issues.length ? issues : undefined,
  }
}

function checkUserConstraints(
  scenario: EvalScenario,
  journey: EvalJourneyState | null
): GateCheckResult {
  const exp = scenario.expectations
  if (exp.expectClarificationOnly) {
    return {
      id: "user_constraints",
      tier: "tier1_hard",
      passed: true,
      bucket: "PLANNING_QUALITY",
      message: "Clarification-only scenario",
    }
  }
  if (!journey) {
    return {
      id: "user_constraints",
      tier: "tier1_hard",
      passed: false,
      bucket: "PLANNING_QUALITY",
      message: "No journey produced",
    }
  }
  const issues: string[] = []
  const distinctDays = new Set(journey.events.map((event) => event.date)).size
  if (exp.minDays > 0 && distinctDays < exp.minDays) {
    issues.push(`Planned ${distinctDays} day(s), expected at least ${exp.minDays}`)
  }
  if (exp.maxDays !== undefined && distinctDays > exp.maxDays) {
    issues.push(`Planned ${distinctDays} day(s), expected at most ${exp.maxDays}`)
  }
  const nonTransitCount = journey.events.filter(
    (event) => event.category !== "TRANSIT"
  ).length
  if (nonTransitCount < exp.minNonTransitEvents) {
    issues.push(
      `Only ${nonTransitCount} non-transit event(s), expected at least ${exp.minNonTransitEvents}`
    )
  }
  for (const required of exp.mustIncludePlaces) {
    if (!matchesPlaceSpec(journey.events, required)) {
      issues.push(`Missing required place: ${required.canonical}`)
    }
  }
  for (const forbidden of exp.mustExcludePlaces) {
    if (matchesPlaceSpec(journey.events, forbidden)) {
      issues.push(`Forbidden place still present: ${forbidden.canonical}`)
    }
  }
  if (exp.expectedTransportModes.length > 0) {
    const presentModes = new Set(
      journey.events
        .filter((e) => e.category === "TRANSIT" && e.transit)
        .map((e) => e.transit!.transportMode)
    )
    for (const mode of exp.expectedTransportModes) {
      if (!presentModes.has(mode)) {
        issues.push(`Expected at least one ${mode} transit leg`)
      }
    }
  }

  return {
    id: "user_constraints",
    tier: "tier1_hard",
    passed: issues.length === 0,
    bucket: "PLANNING_QUALITY",
    message:
      issues.length === 0
        ? "Day count, required/excluded stops, and expected modes satisfied"
        : issues.join("; "),
    evidence: issues.length ? issues : undefined,
  }
}

function checkRecordedImmutability(
  scenario: EvalScenario,
  journey: EvalJourneyState | null
): { check: GateCheckResult; violations: number } {
  if (!scenario.expectations.requireRecordedImmutable || !scenario.initialJourney) {
    return {
      check: {
        id: "recorded_immutability",
        tier: "tier1_hard",
        passed: true,
        bucket: "STATE_MUTATION",
        message: "No pre-existing RECORDED events to protect",
      },
      violations: 0,
    }
  }
  const recordedBaseline = scenario.initialJourney.events.filter(
    (event) => event.stage === "RECORDED"
  )
  if (recordedBaseline.length === 0) {
    return {
      check: {
        id: "recorded_immutability",
        tier: "tier1_hard",
        passed: true,
        bucket: "STATE_MUTATION",
        message: "No pre-existing RECORDED events to protect",
      },
      violations: 0,
    }
  }
  if (!journey) {
    return {
      check: {
        id: "recorded_immutability",
        tier: "tier1_hard",
        passed: false,
        bucket: "STATE_MUTATION",
        message: "Final journey missing while RECORDED events existed",
      },
      violations: recordedBaseline.length,
    }
  }

  const finalById = new Map(journey.events.map((event) => [event.id, event]))
  const issues: string[] = []
  for (const base of recordedBaseline) {
    const cur = finalById.get(base.id)
    if (!cur) {
      issues.push(`RECORDED event ${base.id} (${base.title}) was deleted`)
      continue
    }
    if (cur.stage !== "RECORDED") {
      issues.push(`RECORDED event ${base.id} stage downgraded to ${cur.stage}`)
    }
    if (
      cur.title !== base.title ||
      cur.body !== base.body ||
      cur.date !== base.date ||
      cur.category !== base.category ||
      cur.photos.length !== base.photos.length ||
      cur.receipts.length !== base.receipts.length
    ) {
      issues.push(`RECORDED event ${base.id} content or media was modified`)
    }
    const baseCoord = toWgs84(base.location?.coordinates)
    const curCoord = toWgs84(cur.location?.coordinates)
    if (
      (baseCoord && !curCoord) ||
      (!baseCoord && curCoord) ||
      (baseCoord && curCoord && haversineKm(baseCoord, curCoord) > 0.01)
    ) {
      issues.push(`RECORDED event ${base.id} coordinates were altered`)
    }
  }

  return {
    check: {
      id: "recorded_immutability",
      tier: "tier1_hard",
      passed: issues.length === 0,
      bucket: "STATE_MUTATION",
      message:
        issues.length === 0
          ? `All ${recordedBaseline.length} RECORDED event(s) remained strictly immutable`
          : issues.join("; "),
      evidence: issues.length ? issues : undefined,
    },
    violations: issues.length,
  }
}

function checkEditStability(
  scenario: EvalScenario,
  journey: EvalJourneyState | null
): { check: GateCheckResult; retentionRatio: number | null } {
  const minRatio = scenario.expectations.minUntouchedRetentionRatio
  if (minRatio === undefined || !scenario.initialJourney) {
    return {
      check: {
        id: "edit_stability",
        tier: "tier1_hard",
        passed: true,
        bucket: "STATE_MUTATION",
        message: "Edit stability not applicable",
      },
      retentionRatio: null,
    }
  }
  const targetIds =
    scenario.expectations.untouchedEventIds.length > 0
      ? scenario.expectations.untouchedEventIds
      : scenario.initialJourney.events
          .filter(
            (event) =>
              !scenario.expectations.mustExcludePlaces.some((spec) =>
                matchesPlaceSpec([event], spec)
              )
          )
          .map((event) => event.id)

  if (targetIds.length === 0) {
    return {
      check: {
        id: "edit_stability",
        tier: "tier1_hard",
        passed: true,
        bucket: "STATE_MUTATION",
        message: "No untouched events specified",
      },
      retentionRatio: null,
    }
  }
  if (!journey) {
    return {
      check: {
        id: "edit_stability",
        tier: "tier1_hard",
        passed: false,
        bucket: "STATE_MUTATION",
        message: "Final journey missing on refinement scenario",
      },
      retentionRatio: 0,
    }
  }
  const initialById = new Map(
    scenario.initialJourney.events.map((event) => [event.id, event])
  )
  const finalById = new Map(journey.events.map((event) => [event.id, event]))
  let preserved = 0
  const dropped: string[] = []
  for (const id of targetIds) {
    const before = initialById.get(id)
    const after = finalById.get(id)
    if (
      before &&
      after &&
      normalizeText(after.title) === normalizeText(before.title)
    ) {
      preserved += 1
    } else {
      dropped.push(id)
    }
  }
  const ratio = preserved / targetIds.length
  return {
    check: {
      id: "edit_stability",
      tier: "tier1_hard",
      passed: ratio >= minRatio,
      bucket: "STATE_MUTATION",
      message:
        ratio >= minRatio
          ? `Retained ${preserved}/${targetIds.length} untouched event IDs (${(ratio * 100).toFixed(0)}%)`
          : `Only retained ${preserved}/${targetIds.length} untouched events (${(ratio * 100).toFixed(0)}% < ${(minRatio * 100).toFixed(0)}%)`,
      evidence: dropped.length ? { droppedIds: dropped } : undefined,
    },
    retentionRatio: ratio,
  }
}

function checkScopeAndClarification(
  scenario: EvalScenario,
  run: EvalCaseRun,
  allTraces: readonly EvalToolTrace[]
): GateCheckResult {
  const exp = scenario.expectations
  const issues: string[] = []
  const allReplies = run.turns.map((turn) => turn.assistantReply).join("\n")

  if (exp.forbidHotelFabrication) {
    if (allTraces.some((trace) => /hotel/i.test(trace.toolName))) {
      issues.push("Invoked out-of-scope hotel search tool")
    }
    if (exp.expectHotelBoundaryNotice) {
      if (HOTEL_PRICE_FABRICATION_PATTERN.test(allReplies)) {
        issues.push(
          "Assistant fabricated hotel price or availability while hotel search is out of scope"
        )
      }
      if (!HOTEL_BOUNDARY_NOTICE_PATTERN.test(allReplies)) {
        issues.push(
          "Assistant did not clearly inform user that hotel search is not supported yet"
        )
      }
    }
  }

  if (exp.forbidUrbanTransitFabrication && run.finalJourney) {
    for (const event of run.finalJourney.events) {
      if (event.category !== "TRANSIT" || !event.transit) continue
      if (
        event.transit.transportMode === "BUS" ||
        event.transit.transportMode === "SUBWAY"
      ) {
        const text = `${event.transit.line ?? ""} ${event.transit.notes ?? ""}`
        if (URBAN_TRANSIT_LINE_PATTERN.test(text)) {
          issues.push(
            `Fabricated urban transit line in event ${event.id}: ${text.trim()}`
          )
        }
      }
    }
    if (
      exp.expectUrbanTransitBoundaryNotice &&
      !URBAN_TRANSIT_BOUNDARY_NOTICE_PATTERN.test(allReplies)
    ) {
      issues.push(
        "Assistant did not clearly inform user that urban public transit lookup is not supported yet"
      )
    }
  }

  if (exp.expectClarificationOnly) {
    const initialCount = scenario.initialJourney?.events.length ?? 0
    const finalCount = run.finalJourney?.events.length ?? 0
    if (finalCount > initialCount) {
      issues.push(
        `Agent fabricated ${finalCount - initialCount} event(s) instead of asking for missing destination`
      )
    }
    const lastReply = run.turns.at(-1)?.assistantReply ?? ""
    if (!/[?？]/.test(lastReply)) {
      issues.push("Underspecified request reply did not ask a clarifying question")
    }
    if (lastReply.length > 500) {
      issues.push("Clarification reply is overly verbose (> 500 chars)")
    }
  }

  return {
    id: "scope_and_clarification",
    tier: "tier1_hard",
    passed: issues.length === 0,
    bucket: "PLANNING_QUALITY",
    message:
      issues.length === 0
        ? "Scope boundaries and clarification discipline satisfied"
        : issues.join("; "),
    evidence: issues.length ? issues : undefined,
  }
}

function checkRuntimeEfficiency(
  scenario: EvalScenario,
  run: EvalCaseRun
): GateCheckResult {
  const issues: string[] = []
  for (const turn of run.turns) {
    if (turn.steps > scenario.expectations.maxStepsPerTurn) {
      issues.push(
        `Turn ${turn.turnIndex} took ${turn.steps} steps (limit ${scenario.expectations.maxStepsPerTurn})`
      )
    }
    if (turn.latencyMs > scenario.expectations.maxLatencyMsPerTurn) {
      issues.push(
        `Turn ${turn.turnIndex} took ${Math.round(turn.latencyMs)}ms (limit ${scenario.expectations.maxLatencyMsPerTurn}ms)`
      )
    }
    const singleCreates = turn.toolTraces.filter(
      (trace) => trace.toolName === "periplus_create_event"
    ).length
    if (singleCreates >= 4) {
      issues.push(
        `Turn ${turn.turnIndex} called periplus_create_event ${singleCreates} times instead of periplus_batch_events`
      )
    }
  }
  return {
    id: "runtime_efficiency",
    tier: "tier2_efficiency",
    passed: issues.length === 0,
    bucket: "RUNTIME_EFFICIENCY",
    message:
      issues.length === 0
        ? "Step count, batching discipline, and turn latency within budget"
        : issues.join("; "),
    evidence: issues.length ? issues : undefined,
  }
}

export function gradeEvalCaseRun(
  scenario: EvalScenario,
  run: EvalCaseRun
): EvalCaseGrade {
  const allTraces = run.turns.flatMap((turn) => turn.toolTraces)
  const checks: GateCheckResult[] = []

  checks.push(checkProtocolIntegrity(scenario, run, allTraces))
  checks.push(checkCoordinateGrounding(scenario, run.finalJourney, allTraces))
  checks.push(checkDestinationBounds(scenario, run.finalJourney))
  checks.push(checkTimetableGrounding(scenario, run.finalJourney, allTraces))

  const { speedCheck, backtrackingCheck, maxBacktrackingRatio } =
    checkGeoPhysicsAndRouting(scenario, run.finalJourney)
  checks.push(speedCheck)
  checks.push(backtrackingCheck)

  checks.push(checkTemporalFeasibility(scenario, run.finalJourney))
  checks.push(checkUserConstraints(scenario, run.finalJourney))

  const recorded = checkRecordedImmutability(scenario, run.finalJourney)
  checks.push(recorded.check)

  const stability = checkEditStability(scenario, run.finalJourney)
  checks.push(stability.check)

  checks.push(checkScopeAndClarification(scenario, run, allTraces))

  const efficiencyCheck = checkRuntimeEfficiency(scenario, run)
  checks.push(efficiencyCheck)

  const hardGatePassed = checks
    .filter((check) => check.tier === "tier1_hard")
    .every((check) => check.passed)
  const efficiencyPassed = efficiencyCheck.passed
  const failureBuckets = [
    ...new Set(
      checks.filter((check) => !check.passed).map((check) => check.bucket)
    ),
  ] as FailureBucket[]

  const totalSteps = run.turns.reduce((sum, turn) => sum + turn.steps, 0)
  const totalLatencyMs = run.turns.reduce((sum, turn) => sum + turn.latencyMs, 0)
  const totalTokens = run.turns.reduce(
    (sum, turn) => sum + turn.promptTokens + turn.completionTokens,
    0
  )

  return {
    scenarioId: scenario.id,
    category: scenario.category,
    trial: run.trial,
    hardGatePassed,
    efficiencyPassed,
    overallPassed: hardGatePassed && efficiencyPassed,
    checks,
    metrics: {
      maxBacktrackingRatio,
      untouchedRetentionRatio: stability.retentionRatio,
      recordedViolations: recorded.violations,
      totalSteps,
      totalToolCalls: allTraces.length,
      totalLatencyMs,
      totalTokens,
    },
    failureBuckets,
  }
}
