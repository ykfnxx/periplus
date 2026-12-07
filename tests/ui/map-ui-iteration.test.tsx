import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { ComponentProps } from "react"
import type { JourneyEvent, JourneySnapshot } from "@/modules/domain/contracts"
import type RecordMap from "@/modules/travelogue/ui/map/RecordMap"

const mapPropsHistory: Array<ComponentProps<typeof RecordMap>> = []

vi.mock("@/modules/travelogue/ui/map/RecordMap", () => ({
  default: (props: ComponentProps<typeof RecordMap>) => {
    mapPropsHistory.push(props)
    return (
      <div
        data-testid="mock-record-map"
        data-selected={props.selectedEventId ?? ""}
        data-focus-id={String(props.focusId ?? 0)}
        data-focus-mode={props.focusMode ?? "event"}
        data-highlighted-journey={props.highlightedJourneyId ?? ""}
      />
    )
  },
}))

import RecordingWorkbench from "@/modules/travelogue/ui/workbench/RecordingWorkbench"
import JourneyLibrary from "@/modules/travelogue/ui/library/JourneyLibrary"
import EventTimeline from "@/modules/travelogue/ui/events/EventTimeline"

const now = "2026-10-28T08:00:00Z"

function makeEvent(
  overrides: Partial<JourneyEvent> & { id: string }
): JourneyEvent {
  return {
    source: { userId: "u1", name: "测试", image: null },
    title: "事件",
    stage: "RECORDED",
    body: "",
    category: "VISIT",
    date: "2026-10-28",
    time: "09:15",
    timeZone: "Asia/Shanghai",
    location: null,
    photos: [],
    receipts: [],
    createdAt: now,
    updatedAt: now,
    canEdit: true,
    canRemove: true,
    ...overrides,
  }
}

const sampleJourney: JourneySnapshot = {
  id: "j-1",
  ownerId: "u1",
  role: "OWNER",
  revision: 1,
  title: "杭州秋游",
  description: "",
  status: "ACTIVE",
  planBaselineRevision: null,
  visibility: "PRIVATE",
  createdAt: now,
  updatedAt: now,
  events: [
    makeEvent({
      id: "e-1",
      title: "断桥残雪",
      location: {
        name: "断桥",
        address: null,
        coordinates: { lng: 120.15, lat: 30.26, coordinateSystem: "WGS84" },
      },
    }),
    makeEvent({
      id: "e-2",
      category: "MEAL",
      title: "楼外楼午饭",
      time: "12:00",
      location: {
        name: "孤山路30号",
        address: null,
        coordinates: { lng: 120.142, lat: 30.252, coordinateSystem: "WGS84" },
      },
    }),
  ],
}

beforeEach(() => {
  mapPropsHistory.length = 0
  vi.stubGlobal("innerWidth", 1280)
  vi.stubGlobal("innerHeight", 820)
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query.includes("min-width: 768px"),
    addListener() {},
    removeListener() {},
    addEventListener() {},
    removeEventListener() {},
  }))
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  )
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe("workbench and library map UI interactions", () => {
  it("syncs map selection and focusId when opening event details from card title or clicking card location", async () => {
    render(
      <RecordingWorkbench
        snapshot={{
          journey: sampleJourney,
          weather: {},
          loading: false,
          error: null,
          conflict: false,
          saving: 0,
          uploads: [],
        }}
        actions={{
          load: async () => {},
          removeEvent: async () => {},
          moveEvent: async () => {},
          arrive: vi.fn(), skip: vi.fn(), undo: vi.fn(), readRevision: vi.fn(),
          saveJourney: async () => {},
        }}
        panels={{
          EventEditor: () => null,
          PhotoPanel: () => null,
          ReceiptDetails: () => null,
          ReceiptImport: () => null,
          JourneyMembers: () => null,
          RevisionReload: () => null,
        }}
        draftEntry={null}
        onBack={() => {}}
      />
    )

    const mapEl = await screen.findByTestId("mock-record-map")
    expect(mapEl.dataset.selected).toBe("")
    expect(mapEl.dataset.focusId).toBe("0")

    // Clicking card location button locates the record's own coordinates explicitly.
    fireEvent.click(screen.getByRole("button", { name: "定位到断桥" }))
    expect(mapEl.dataset.selected).toBe("e-1")
    expect(mapEl.dataset.focusMode).toBe("location")
    expect(Number(mapEl.dataset.focusId)).toBeGreaterThan(0)
    const afterLocateFocus = Number(mapEl.dataset.focusId)

    // Clicking another card's title opens details AND switches back to ordinary event focus.
    fireEvent.click(
      screen.getByRole("button", { name: "展开楼外楼午饭的详情" })
    )
    expect(mapEl.dataset.selected).toBe("e-2")
    expect(mapEl.dataset.focusMode).toBe("event")
    expect(Number(mapEl.dataset.focusId)).toBeGreaterThan(afterLocateFocus)
  })

  it("renders visible current event title in EventTimeline footer alongside time and date", () => {
    const { container } = render(
      <EventTimeline
        events={sampleJourney.events}
        selectedId="e-2"
        compact={false}
        canEdit={true}
        loading={false}
        onSelect={() => {}}
        onOpen={() => {}}
        onEdit={() => {}}
        onRemove={() => {}}
      />
    )

    const footer = container.querySelector(
      ".journal-timeline-date"
    ) as HTMLElement
    expect(footer).not.toBeNull()
    const titleEl = footer.querySelector(".journal-timeline-title")
    expect(titleEl).not.toBeNull()
    expect(titleEl?.classList.contains("sr-only")).toBe(false)
    expect(titleEl?.textContent).toBe("楼外楼午饭")
    expect(within(footer).getByText("12:00")).toBeInTheDocument()

    cleanup()
    const transitEvent = makeEvent({
      id: "e-transit",
      category: "TRANSIT",
      title: "",
      body: "靠窗看风景",
      transit: {
        fromName: "杭州东站",
        toName: "上海虹桥",
        transportMode: "TRAIN",
      },
    })
    const { container: transitContainer } = render(
      <EventTimeline
        events={[transitEvent]}
        selectedId="e-transit"
        compact={false}
        canEdit={true}
        loading={false}
        onSelect={() => {}}
        onOpen={() => {}}
        onEdit={() => {}}
        onRemove={() => {}}
      />
    )
    expect(
      transitContainer.querySelector(".journal-timeline-title")?.textContent
    ).toBe("杭州东站 → 上海虹桥")
  })

  it("highlights matching journey markers when hovering or focusing a journey card in JourneyLibrary", async () => {
    render(
      <JourneyLibrary
        draftEntry={null}
        onSignOut={async () => {}}
        journeys={[
          {
            id: "j-1",
            ownerId: "u1",
            role: "OWNER",
            revision: 1,
            title: "杭州秋游",
            description: "",
            status: "ACTIVE",
            planBaselineRevision: null,
            visibility: "PRIVATE",
            coverUrl: null,
            eventCount: 2,
            photoCount: 1,
            startDate: "2026-10-28",
            endDate: "2026-10-28",
            createdAt: now,
            updatedAt: now,
          },
        ]}
        loading={false}
        error={null}
        onCreate={async () => {}}
        onOpen={() => {}}
        onRename={async () => {}}
        onRetry={() => {}}
      />
    )

    const mapEl = await screen.findByTestId("mock-record-map")
    expect(mapEl.dataset.highlightedJourney).toBe("")

    const card = screen
      .getByRole("button", { name: "杭州秋游" })
      .closest("article")!
    fireEvent.focus(card)
    expect(mapEl.dataset.highlightedJourney).toBe("j-1")

    fireEvent.blur(card)
    expect(mapEl.dataset.highlightedJourney).toBe("")
  })
})
