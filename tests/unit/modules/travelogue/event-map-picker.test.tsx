import type { ComponentProps } from "react"
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import type RecordMap from "@/modules/travelogue/ui/map/RecordMap"
import RecordingController from "@/modules/travelogue/react/RecordingController"
import DraftEditor from "@/modules/travelogue/react/DraftEditorController"
import { createRecordingStore } from "@/modules/travelogue/application/recording-session"
import { draftStorage } from "@/modules/travelogue/adapters/draft-indexeddb"
import { recordingApi } from "@/modules/travelogue/adapters/recording-api-client"
import { eventContent } from "@/modules/travelogue/model/event-draft"
import { transitJourneyFixture } from "@/tests/fixtures/journey"

const sampleJourney = transitJourneyFixture("map-user")

vi.mock("@/modules/travelogue/ui/map/RecordMap", () => ({
  default: ({ onPick, picking, insets }: ComponentProps<typeof RecordMap>) => (
    <button
      type="button"
      data-insets={JSON.stringify(insets)}
      disabled={!picking}
      onClick={() => onPick?.({ lat: 30.26, lng: 120.15 }, "断桥")}
    >
      地图上的断桥
    </button>
  ),
}))

beforeEach(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  )
  vi.stubGlobal(
    "URL",
    class extends URL {
      static createObjectURL() {
        return "blob:selected-photo"
      }
      static revokeObjectURL() {}
    }
  )
  vi.spyOn(draftStorage, "put").mockResolvedValue("draft-id")
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

it.each([390, 1280])(
  "keeps a mounted editor, files and panel size when picking at %ipx",
  async (width) => {
    vi.stubGlobal("innerWidth", width)
    const store = createRecordingStore(sampleJourney.id, {
      ...recordingApi,
      get: async () => structuredClone(sampleJourney),
    })
    await store.getState().load()
    const { container } = render(
      <RecordingController
        userId="map-user"
        store={store}
        onBack={() => {}}
        initialRequest={{ add: true }}
      />
    )
    const panel = screen.getByRole("region", { name: "旅程面板" })
    const originalSnap = panel.getAttribute("data-sheet-snap")
    if (width === 390) expect(originalSnap).toBe("full")
    const title = await screen.findByLabelText("记录标题")
    fireEvent.change(title, { target: { value: "下雨时的桥" } })
    const input = panel.querySelector('input[type="file"]')!
    fireEvent.change(input, {
      target: {
        files: [new File(["photo"], "桥.jpg", { type: "image/jpeg" })],
      },
    })
    fireEvent.click(screen.getByRole("button", { name: "位置" }))
    expect(panel).toHaveAttribute("inert")
    expect(panel).toHaveAttribute("data-picking", "true")
    expect(container.querySelector(".journal-map-controls")).toHaveAttribute(
      "inert"
    )
    expect(
      screen.getByRole("button", { name: "地图上的断桥" })
    ).toHaveAttribute(
      "data-insets",
      JSON.stringify({ top: 0, right: 0, bottom: 0, left: 0 })
    )
    expect(screen.queryByRole("form", { name: "确认所选地点" })).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "地图上的断桥" }))
    expect(screen.queryByRole("button", { name: "移除" })).toBeNull()
    fireEvent.change(screen.getByLabelText("地点名称"), {
      target: { value: "  断桥雨景  " },
    })
    fireEvent.click(screen.getByRole("button", { name: "确认" }))
    await screen.findByRole("button", { name: "断桥雨景" })
    expect(screen.getByLabelText("记录标题")).toBe(title)
    expect(title).toHaveValue("下雨时的桥")
    expect(
      screen.getByRole("button", { name: "移除待上传照片 桥.jpg" })
    ).toBeEnabled()
    expect(panel.getAttribute("data-sheet-snap")).toBe(originalSnap)
    expect(panel).not.toHaveAttribute("inert")

    fireEvent.click(screen.getByRole("button", { name: "断桥雨景" }))
    fireEvent.change(screen.getByLabelText("地点名称"), {
      target: { value: "取消的名称" },
    })
    fireEvent.keyDown(window, { key: "Escape" })
    fireEvent.click(screen.getByRole("button", { name: "断桥雨景" }))
    fireEvent.click(screen.getByRole("button", { name: "移除" }))
    await screen.findByRole("button", { name: "位置" })
  }
)

it("opens a separate full-map dialog for standalone drafts and returns to the same form and endpoint", async () => {
  const draft = {
    id: "draft-id",
    userId: "map-user",
    journey: sampleJourney,
    content: eventContent(),
    updatedAt: sampleJourney.updatedAt,
    photos: [],
  }
  render(
    <DraftEditor
      initial={draft}
      journeys={[sampleJourney]}
      onClose={vi.fn()}
      onSaved={vi.fn()}
    />
  )
  const title = screen.getByLabelText("记录标题")
  fireEvent.change(title, { target: { value: "港口晚班船" } })
  const photo = new File(["photo"], "船.jpg", { type: "image/jpeg" })
  fireEvent.change(document.querySelector('input[type="file"]')!, {
    target: { files: [photo] },
  })
  fireEvent.click(screen.getByRole("button", { name: "交通" }))
  for (const side of ["出发地", "目的地"]) {
    fireEvent.click(screen.getByRole("button", { name: side + "地图选点" }))
    const map = within(
      await screen.findByRole("dialog", { name: "在地图上选择地点" })
    )
    expect(map.getByRole("region", { name: "地图选点" })).toHaveTextContent(
      side
    )
    fireEvent.click(map.getByRole("button", { name: "地图上的断桥" }))
    if (side === "出发地") {
      fireEvent.change(map.getByLabelText("地点名称"), {
        target: { value: "外滩码头" },
      })
      fireEvent.click(map.getByRole("button", { name: "确认" }))
      await waitFor(() =>
        expect(screen.getByRole("textbox", { name: side })).toHaveValue(
          "外滩码头"
        )
      )
    } else {
      fireEvent.click(map.getByRole("button", { name: "返回" }))
      expect(screen.getByRole("textbox", { name: side })).toHaveValue("")
    }
  }
  expect(
    screen.getByRole("button", { name: "移除待上传照片 船.jpg" })
  ).toBeEnabled()
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "游览" }))
  })
  expect(screen.getByLabelText("记录标题")).toHaveValue("港口晚班船")
  expect(vi.mocked(draftStorage.put).mock.lastCall?.[0].photos[0].file).toBe(
    photo
  )
})

it("preserves an existing event's edits when returning from a replacement pin", async () => {
  const store = createRecordingStore(sampleJourney.id, {
    ...recordingApi,
    get: async () => structuredClone(sampleJourney),
  })
  await store.getState().load()
  render(
    <RecordingController
      userId="map-user"
      store={store}
      onBack={() => {}}
    />
  )
  fireEvent.click(screen.getByRole("button", { name: "编辑西湖" }))
  const title = await screen.findByLabelText("记录标题")
  fireEvent.change(title, { target: { value: "下雨的下午" } })
  const location = screen.getByRole("button", { name: "西湖" })
  location.focus()
  fireEvent.click(location)
  expect(screen.getByLabelText("地点名称")).toHaveValue("西湖")
  fireEvent.click(screen.getByRole("button", { name: "地图上的断桥" }))
  fireEvent.click(
    within(screen.getByRole("region", { name: "地图选点" })).getByRole(
      "button",
      { name: "返回" }
    )
  )
  expect(location).toHaveFocus()
  expect(screen.getByLabelText("记录标题")).toBe(title)
  expect(title).toHaveValue("下雨的下午")
  expect(screen.getByRole("button", { name: "西湖" })).toBe(location)
})
