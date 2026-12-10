import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { JourneyEvent, JourneySnapshot } from "@/modules/domain/contracts"
import type { PhotoDto } from "@/modules/domain/photo"
import { recordingApi } from "@/modules/travelogue/adapters/recording-api-client"
import { createRecordingStore } from "@/modules/travelogue/application/recording-session"
import { formatShortUploadError } from "@/modules/travelogue/model/upload-error"
import RecordingEditor from "@/modules/travelogue/react/RecordingController"
import PhotoPanel from "@/modules/travelogue/ui/photos/PhotoPanel"
import EventComposer from "@/modules/travelogue/ui/events/EventComposer"
import { eventContent } from "@/modules/travelogue/model/event-draft"
import {
  MOBILE_COLLAPSED_SHEET_HEIGHT,
  MOBILE_PARTIAL_SHEET_RATIO,
  resolveMobileSheetSnap,
  snapMobileSheetRatio,
} from "@/modules/travelogue/ui/workbench/ResizableMapPanel"
import { collapsedCurtainHeight } from "@/modules/travelogue/ui/workbench/MobileTimelineCurtain"

const now = "2026-11-14T08:00:00Z"

function makeEvent(overrides: Partial<JourneyEvent> = {}): JourneyEvent {
  return {
    id: "e-1",
    source: { userId: "owner", name: "作者", image: null },
    title: "西湖漫步",
    body: "雨后沿湖散步。",
    category: "VISIT",
    stage: "RECORDED",
    date: "2026-11-14",
    time: "10:00",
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

function makeJourney(events: JourneyEvent[]): JourneySnapshot {
  return {
    id: "j-1",
    ownerId: "owner",
    role: "OWNER",
    revision: 1,
    title: "杭州三日游",
    description: "",
    status: "ACTIVE",
    planBaselineRevision: null,
    visibility: "PRIVATE",
    createdAt: now,
    updatedAt: now,
    events,
  }
}

beforeEach(() => {
  vi.stubGlobal("innerWidth", 390)
  vi.stubGlobal("innerHeight", 844)
  vi.stubGlobal("scrollTo", vi.fn())
  Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
    configurable: true,
    value: vi.fn(),
  })
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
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
  vi.stubGlobal(
    "URL",
    class extends URL {
      static createObjectURL() {
        return "blob:preview"
      }
      static revokeObjectURL() {}
    }
  )
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  Reflect.deleteProperty(HTMLElement.prototype, "scrollIntoView")
})

describe("mobile drawer snapping, view switch visibility, and upload feedback", () => {
  it("snaps mobile sheet cleanly across collapsed, partial, and full stops on tap, drag, and flick", () => {
    expect(resolveMobileSheetSnap(0)).toBe("collapsed")
    expect(resolveMobileSheetSnap(MOBILE_PARTIAL_SHEET_RATIO)).toBe("partial")
    expect(resolveMobileSheetSnap(1)).toBe("full")

    // Tap collapsed bar opens to partial; tap full bar returns to partial
    expect(
      snapMobileSheetRatio({
        currentHeight: MOBILE_COLLAPSED_SHEET_HEIGHT,
        viewportHeight: 844,
        startRatio: 0,
        deltaY: 0,
      })
    ).toBe(MOBILE_PARTIAL_SHEET_RATIO)
    expect(
      snapMobileSheetRatio({
        currentHeight: 844,
        viewportHeight: 844,
        startRatio: 1,
        deltaY: 0,
      })
    ).toBe(MOBILE_PARTIAL_SHEET_RATIO)

    // Fast upward flick from collapsed advances to partial
    expect(
      snapMobileSheetRatio({
        currentHeight: 90,
        viewportHeight: 844,
        startRatio: 0,
        deltaY: 54,
        velocityY: -0.6,
      })
    ).toBe(MOBILE_PARTIAL_SHEET_RATIO)

    // Fast downward flick from full returns to partial
    expect(
      snapMobileSheetRatio({
        currentHeight: 770,
        viewportHeight: 844,
        startRatio: 1,
        deltaY: -74,
        velocityY: 0.7,
      })
    ).toBe(MOBILE_PARTIAL_SHEET_RATIO)
  })

  it("hides top view switcher when mobile sheet is full, in event details, in subpages, or in expanded timeline curtain", async () => {
    const journey = makeJourney([makeEvent()])
    const store = createRecordingStore("j-1", {
      ...recordingApi,
      get: async () => structuredClone(journey),
    })
    await store.getState().load()

    const { container } = render(
      <RecordingEditor
        userId="owner"
        store={store}
        onBack={() => {}}
        mapPreview={<div>地图</div>}
      />
    )

    const switcher = screen.getByRole("group", { name: "游记展示方式" })
    expect(switcher).not.toHaveAttribute("data-hidden")

    // Expand list sheet to full via keyboard -> top switcher hides
    const handle = screen.getByRole("separator", { name: "拖动调整面板高度" })
    fireEvent.keyDown(handle, { key: "ArrowUp" })
    expect(container.querySelector(".journal-sheet")).toHaveAttribute(
      "data-sheet-snap",
      "full"
    )
    expect(switcher).toHaveAttribute("data-hidden", "true")

    // Return to partial -> top switcher reappears
    fireEvent.keyDown(handle, { key: "ArrowDown" })
    expect(switcher).not.toHaveAttribute("data-hidden")

    // Open event details -> top switcher hides on mobile
    fireEvent.click(screen.getByRole("button", { name: "展开西湖漫步的详情" }))
    expect(switcher).toHaveAttribute("data-hidden", "true")

    // Open photo subpage -> no duplicate 完成 button, only 返回
    fireEvent.click(screen.getByRole("button", { name: "整理照片" }))
    expect(
      await screen.findByRole("button", { name: "返回" })
    ).toBeInTheDocument()
    expect(
      screen.queryByRole("button", { name: "完成" })
    ).not.toBeInTheDocument()
    expect(switcher).toHaveAttribute("data-hidden", "true")

    // Return to list and switch to timeline
    fireEvent.click(screen.getByRole("button", { name: "返回" }))
    fireEvent.click(screen.getByRole("button", { name: "关闭详情" }))
    expect(switcher).not.toHaveAttribute("data-hidden")

    fireEvent.click(screen.getByRole("button", { name: "时间轴" }))
    expect(collapsedCurtainHeight).toBe(168)
    const expandCurtain = await screen.findByRole("button", {
      name: "展开事件卡片",
    })
    expect(
      screen.queryByRole("button", { name: "全屏阅读事件" })
    ).not.toBeInTheDocument()

    // Open timeline curtain card -> top switcher hides
    fireEvent.click(expandCurtain)
    expect(switcher).toHaveAttribute("data-hidden", "true")
  })

  it("reports upload progress and concise failure reasons across store, PhotoPanel, and EventComposer", async () => {
    const journey = makeJourney([makeEvent()])
    let onProgressRef:
      | ((p: { loaded: number; total: number; percent: number }) => void)
      | undefined
    let rejectUpload!: (error: Error) => void

    const store = createRecordingStore("j-1", {
      ...recordingApi,
      get: async () => structuredClone(journey),
      upload: vi.fn((_file, _id, onProgress) => {
        onProgressRef = onProgress
        return new Promise<PhotoDto>((_, reject) => {
          rejectUpload = reject
        })
      }),
    })
    await store.getState().load()

    const file = new File(["image-bytes"], "lake.jpg", { type: "image/jpeg" })
    act(() => {
      store.getState().addFiles("e-1", [file])
    })

    await waitFor(() => expect(onProgressRef).toBeDefined())
    act(() => {
      onProgressRef?.({ loaded: 64, total: 100, percent: 64 })
    })

    expect(store.getState().uploads[0]).toMatchObject({
      status: "uploading",
      phase: "uploading",
      progress: 64,
    })

    const { rerender } = render(
      <PhotoPanel
        subpage
        journey={journey}
        uploads={store.getState().uploads}
        eventId="e-1"
        revisionNotice={null}
        onDirtyChange={() => {}}
        onClose={() => {}}
        actions={{
          reorder: async () => {},
          cover: async () => {},
          remove: async () => {},
          move: async () => {},
          location: async () => {},
          add: () => {},
          retry: () => {},
          discard: () => {},
        }}
      />
    )
    expect(screen.getByRole("progressbar")).toHaveAttribute(
      "aria-valuenow",
      "64"
    )
    expect(screen.getByRole("status")).toHaveTextContent("正在上传 64%")

    await act(async () => {
      rejectUpload(new TypeError("Failed to fetch"))
      await Promise.resolve()
    })
    await waitFor(() =>
      expect(store.getState().uploads[0]?.status).toBe("failed")
    )
    expect(store.getState().uploads[0]?.error).toBe("网络中断，请重试")

    rerender(
      <PhotoPanel
        subpage
        journey={journey}
        uploads={store.getState().uploads}
        eventId="e-1"
        revisionNotice={null}
        onDirtyChange={() => {}}
        onClose={() => {}}
        actions={{
          reorder: async () => {},
          cover: async () => {},
          remove: async () => {},
          move: async () => {},
          location: async () => {},
          add: () => {},
          retry: () => {},
          discard: () => {},
        }}
      />
    )
    expect(screen.getByRole("alert")).toHaveTextContent("网络中断，请重试")

    cleanup()
    const retry = vi.fn()
    render(
      <EventComposer
        draft={eventContent()}
        files={[]}
        photos={[]}
        uploads={store.getState().uploads}
        busy={false}
        onChange={vi.fn()}
        onFiles={vi.fn()}
        onRetryUpload={retry}
        onPickLocation={vi.fn()}
      />
    )
    const alert = screen.getByRole("alert")
    expect(alert).toHaveTextContent("lake.jpg：网络中断，请重试")
    fireEvent.click(within(alert).getByRole("button", { name: "重试" }))
    expect(retry).toHaveBeenCalledWith(store.getState().uploads[0]!.id)
  })

  it("rejects unsupported image types immediately with a concise reason and normalizes browser network errors", async () => {
    const heic = new File(["raw"], "photo.heic", { type: "image/heic" })
    await expect(recordingApi.upload(heic, "u-heic")).rejects.toThrow(
      "格式不支持"
    )
    expect(formatShortUploadError(new TypeError("Load failed"))).toBe(
      "网络中断，请重试"
    )
    expect(formatShortUploadError(new Error("Request timed out"))).toBe(
      "上传超时，请重试"
    )
  })

  it("streams real XHR upload progress percentages and maps XHR network/timeout errors concisely", async () => {
    const events: number[] = []
    const setHeader = vi.fn()
    class MockXhr {
      static mode: "ok" | "error" | "timeout" = "ok"
      status = 201
      responseText = JSON.stringify({ id: "photo-1" })
      timeout = 0
      upload: {
        onprogress:
          | ((event: {
              lengthComputable: boolean
              loaded: number
              total: number
            }) => void)
          | null
        onload: (() => void) | null
      } = { onprogress: null, onload: null }
      onload: (() => void) | null = null
      onerror: (() => void) | null = null
      ontimeout: (() => void) | null = null
      onabort: (() => void) | null = null
      open() {}
      setRequestHeader = setHeader
      send() {
        queueMicrotask(() => {
          if (MockXhr.mode === "error") {
            this.onerror?.()
            return
          }
          if (MockXhr.mode === "timeout") {
            this.ontimeout?.()
            return
          }
          this.upload.onprogress?.({
            lengthComputable: true,
            loaded: 25,
            total: 100,
          })
          this.upload.onprogress?.({
            lengthComputable: true,
            loaded: 80,
            total: 100,
          })
          this.upload.onload?.()
          this.onload?.()
        })
      }
    }
    vi.stubGlobal("XMLHttpRequest", MockXhr)
    const file = new File(["hello"], "ok.jpg", { type: "image/jpeg" })
    MockXhr.mode = "ok"
    const res = await recordingApi.upload(
      file,
      "u-1",
      ({ percent }) => events.push(percent),
      "member"
    )
    expect(setHeader.mock.calls).toEqual([["X-Periplus-User", "member"]])
    setHeader.mockClear()
    await recordingApi.upload(file, "draft-upload", undefined, {
      draftUserId: "author",
    })
    expect(setHeader.mock.calls).toEqual([["X-Draft-User", "author"]])
    expect(res).toEqual({ id: "photo-1" })
    expect(events).toEqual([25, 80, 100, 100])

    MockXhr.mode = "error"
    await expect(recordingApi.upload(file, "u-2")).rejects.toThrow("网络中断")

    MockXhr.mode = "timeout"
    await expect(recordingApi.upload(file, "u-3")).rejects.toThrow("上传超时")
  })
})
