import type { ComponentProps } from "react"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import RecordingWorkbench, {
  type RecordingPanels,
} from "@/modules/travelogue/ui/workbench/RecordingWorkbench"
import type RecordMap from "@/modules/travelogue/ui/map/RecordMap"
import { transitJourneyFixture } from "../fixtures/journey"

vi.mock("@/modules/travelogue/ui/map/RecordMap", () => ({
  default: ({ insets }: ComponentProps<typeof RecordMap>) => (
    <output data-testid="left-inset">{insets?.left}</output>
  ),
}))
vi.mock("react-resizable-panels", () => ({
  Group: () => null,
  Panel: () => null,
  Separator: () => null,
}))

const panels: RecordingPanels = {
  Planning: ({ onOpen }) =>
    onOpen ? (
      <button onClick={onOpen}>底栏</button>
    ) : (
      <textarea aria-label="规划草稿" data-planning-input />
    ),
  EventEditor: () => null,
  PhotoPanel: () => null,
  ReceiptDetails: () => null,
  ReceiptImport: () => null,
  JourneyMembers: () => null,
  RevisionReload: () => null,
}
function mount() {
  return render(
    <RecordingWorkbench
      snapshot={{
        journey: transitJourneyFixture(),
        loading: false,
        weather: {},
        conflict: false,
        saving: 0,
        uploads: [],
        error: null,
      }}
      actions={{
        load: vi.fn(),
        arrive: vi.fn(),
        skip: vi.fn(),
        undo: vi.fn(),
        removeEvent: vi.fn(),
        readRevision: vi.fn(),
        moveEvent: vi.fn(),
        saveJourney: vi.fn(),
      }}
      panels={panels}
      draftEntry={null}
      onBack={vi.fn()}
    />
  )
}
beforeEach(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  )
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
  }))
  vi.stubGlobal("innerHeight", 800)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it("releases map insets on fold and opens planning inside the timeline", async () => {
  vi.stubGlobal("innerWidth", 1280)
  mount()
  const left = await screen.findByTestId("left-inset")
  expect(Number(left.textContent)).toBeGreaterThan(360)
  fireEvent.keyDown(window, { key: "[" })
  expect(left).toHaveTextContent("24")
  fireEvent.click(screen.getByRole("button", { name: "展开面板" }))
  expect(Number(left.textContent)).toBeGreaterThan(360)
  fireEvent.click(screen.getByRole("button", { name: "时间轴" }))
  fireEvent.click(screen.getByRole("button", { name: "规划" }))
  expect(
    screen.getByRole("complementary", { name: "时间轴规划" })
  ).toBeInTheDocument()
  expect(screen.getByRole("main")).toHaveAttribute("data-view", "timeline")
  fireEvent.keyDown(window, { key: "Escape" })
  expect(screen.queryByRole("complementary", { name: "时间轴规划" })).toBeNull()
})

it("opens planning at half height and keeps all three mobile snaps operable", () => {
  vi.stubGlobal("innerWidth", 390)
  mount()
  fireEvent.click(screen.getByRole("button", { name: "规划" }))
  const panel = screen.getByRole("region", { name: "旅程面板" })
  const handle = screen.getByRole("separator", { name: "拖动调整面板高度" })
  expect(panel.style.getPropertyValue("--journal-sheet-height")).toBe("55%")
  fireEvent.keyDown(handle, { key: "End" })
  expect(panel.style.getPropertyValue("--journal-sheet-height")).toBe("92%")
  fireEvent.keyDown(handle, { key: "Home" })
  expect(panel.style.getPropertyValue("--journal-sheet-height")).toContain(
    "68px"
  )
  fireEvent.click(screen.getByRole("button", { name: "展开面板" }))
  expect(panel).toHaveAttribute("data-sheet-snap", "partial")
})
