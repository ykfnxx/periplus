"use client"

import {
  Fragment,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MutableRefObject,
  type ReactNode,
} from "react"
import { useStore } from "zustand"
import { DragDropProvider, PointerSensor, KeyboardSensor } from "@dnd-kit/react"
import {
  Accessibility,
  PointerActivationConstraints,
  type DragStartEvent,
  type DragOverEvent,
  type DragEndEvent,
} from "@dnd-kit/dom"
import { isSortable } from "@dnd-kit/react/sortable"
import { Plus, Route } from "lucide-react"
import { Button } from "@/components/kumo/components/button/button"
import type {
  EventContent,
  EventWeather,
  JourneyEvent,
  JourneySnapshot,
} from "@/modules/domain/contracts"
import { dateLabel } from "@/modules/domain/formatting"
import type { RecordingActions, RecordUpload } from "../../contracts"
import EventCard from "../events/EventCard"
import type { WorkbenchStore } from "../state/workbench-store"
import type { RecordingPanels } from "./WorkbenchSubpageRouter"

const cardSensors = [
  PointerSensor.configure({
    activationConstraints: [
      new PointerActivationConstraints.Distance({ value: 8 }),
    ],
    activatorElements: (source) => [source.element],
    preventActivation(event, source) {
      return (
        (event.pointerType === "touch" &&
          !source.handle?.contains(event.target as Node)) ||
        (event.target instanceof Element &&
          !!event.target.closest("[data-photo-strip]")) ||
        !!PointerSensor.defaults.preventActivation?.(event, source)
      )
    },
  }),
  KeyboardSensor.configure({
    keyboardCodes: {
      ...KeyboardSensor.defaults.keyboardCodes,
      start: ["Space"],
    },
  }),
]

const cardAccessibility = Accessibility.configure({
  screenReaderInstructions: {
    draggable: "按空格提起事件，方向键调整顺序，再按空格放下；按 Escape 取消。",
  },
  announcements: {
    dragstart: ({ operation: { source } }: DragStartEvent) =>
      isSortable(source)
        ? `已提起“${source.data.title}”，位于第${source.initialIndex + 1}项。`
        : undefined,
    dragover: ({ operation: { source, target } }: DragOverEvent) =>
      isSortable(source) && isSortable(target) && source.id !== target.id
        ? `正在将“${source.data.title}”移到“${target.data.title}”的位置。`
        : undefined,
    dragend: ({ operation: { source }, canceled }: DragEndEvent) =>
      isSortable(source)
        ? canceled
          ? `已取消调整“${source.data.title}”的顺序。`
          : `已放下“${source.data.title}”，位于第${source.index + 1}项。`
        : undefined,
  },
})

function syncStreamCardsToSlots(
  stream: HTMLElement | null,
  events: JourneyEvent[] | undefined
) {
  if (!stream || !events) return
  for (const entry of events) {
    const anchor = stream.querySelector(
      `[data-before-record="${CSS.escape(entry.id)}"]`
    )
    const card = stream.querySelector(
      `[data-record-id="${CSS.escape(entry.id)}"]:not([data-dnd-placeholder])`
    )
    if (anchor && card && anchor.nextElementSibling !== card) {
      anchor.insertAdjacentElement("afterend", card)
    }
  }
}

function GapSlot({
  beforeRecordId,
  afterEventId,
  date,
  canInsert,
  onInsert,
}: {
  beforeRecordId?: string
  afterEventId: string | null
  date?: string
  canInsert: boolean
  onInsert: (
    afterEventId: string | null,
    category: EventContent["category"],
    date?: string
  ) => void
}) {
  if (!canInsert)
    return <div className="h-2 shrink-0" data-before-record={beforeRecordId} />
  return (
    <div className="journal-gap-slot" data-before-record={beforeRecordId}>
      <div className="journal-gap-reveal">
        <button
          type="button"
          aria-label="在此处插入记录"
          className="journal-gap-btn"
          onClick={() => onInsert(afterEventId, "VISIT", date)}
        >
          <Plus size={13} />
          <span>记录</span>
        </button>
        <button
          type="button"
          aria-label="在此处插入交通"
          className="journal-gap-btn journal-gap-btn--transit"
          onClick={() => onInsert(afterEventId, "TRANSIT", date)}
        >
          <Route size={13} />
          <span>交通</span>
        </button>
      </div>
    </div>
  )
}

export function UploadStatusBanner({
  uploads,
  canEdit,
  onInspect,
}: {
  uploads: RecordUpload[]
  canEdit: boolean
  onInspect: (eventId: string) => void
}) {
  if (uploads.length === 0) return null
  const failedUploads = uploads.filter((upload) => upload.status === "failed")
  const activeUpload = uploads.find((upload) => upload.status === "uploading")
  return (
    <div
      role={failedUploads.length > 0 ? "alert" : "status"}
      className={`my-2 rounded-2xl border px-3 py-2 text-xs ${
        failedUploads.length > 0
          ? "border-coral/30 bg-journal-card text-coral"
          : "border-journal-line bg-journal-card text-journal-muted"
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="min-w-0 truncate">
          {failedUploads.length > 0
            ? `${failedUploads.length} 张照片上传失败：${failedUploads[0]?.error || "请重试"}`
            : activeUpload?.phase === "saving"
              ? `正在保存照片（共 ${uploads.length} 张）…`
              : `正在上传照片 ${activeUpload?.progress ?? 0}%${uploads.length > 1 ? ` · 共 ${uploads.length} 张` : ""}`}
        </span>
        {canEdit && (failedUploads[0] || activeUpload) && (
          <button
            type="button"
            className="shrink-0 font-medium text-journal-amber underline-offset-2 hover:underline"
            onClick={() => {
              const target = failedUploads[0] || activeUpload
              if (target) onInspect(target.eventId)
            }}
          >
            查看
          </button>
        )}
      </div>
      {failedUploads.length === 0 && activeUpload && (
        <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-journal-soft">
          <div
            className="h-full rounded-full bg-journal-amber transition-[width] duration-150"
            style={{ width: `${activeUpload.progress ?? 0}%` }}
          />
        </div>
      )}
    </div>
  )
}

function DateNavBar({
  ui,
  days,
  dateNavRef,
  onSelectDay,
}: {
  ui: WorkbenchStore
  days: { key: string; first: string }[]
  dateNavRef: MutableRefObject<HTMLElement | null>
  onSelectDay: (day: { key: string; first: string }) => void
}) {
  const activeDay = useStore(ui, (state) => state.activeDay)
  if (!days.length) return null
  return (
    <nav
      ref={dateNavRef}
      aria-label="记录日期"
      className="mt-2.5 flex gap-1.5 overflow-x-auto py-0.5"
    >
      {days.map((day) => {
        const isActive = (activeDay || days[0]?.key) === day.key
        return (
          <Button
            key={day.key}
            data-day-pill={day.key}
            size="sm"
            variant={isActive ? "primary" : "secondary"}
            className="shrink-0 rounded-full"
            aria-pressed={isActive}
            onClick={() => onSelectDay(day)}
          >
            {day.key ? dateLabel(day.key) : "待定"}
          </Button>
        )
      })}
    </nav>
  )
}

export default function EventStreamList({
  ui,
  header,
  journey,
  weather,
  loading,
  error,
  conflict,
  saving,
  uploads,
  canEdit,
  isOwner,
  actions,
  panels,
  mainRef,
  savedScrollTopRef,
  onFitDate,
  onInsert,
  onSelect,
  onExpand,
  onEdit,
  onRemove,
  onRead,
  onReceipt,
  onInspectUploads,
}: {
  ui: WorkbenchStore
  header: ReactNode
  journey: JourneySnapshot | null
  weather: Record<string, EventWeather | null>
  loading: boolean
  error: string | null
  conflict: boolean
  saving: number
  uploads: RecordUpload[]
  canEdit: boolean
  isOwner: boolean
  actions: RecordingActions
  panels: RecordingPanels
  mainRef: MutableRefObject<HTMLElement | null>
  savedScrollTopRef: MutableRefObject<number>
  onFitDate: (date: string) => void
  onInsert: (
    afterEventId: string | null,
    category: EventContent["category"],
    date?: string
  ) => void
  onSelect: (eventId: string) => void
  onExpand: (eventId: string, index?: number) => void
  onEdit: (eventId: string) => void
  onRemove: (entry: JourneyEvent) => void
  onRead: (eventId: string) => void
  onReceipt: (eventId: string, assetId: string) => void
  onInspectUploads: (eventId: string) => void
}) {
  const selected = useStore(ui, (state) => state.selected)
  const [sortReset, setSortReset] = useState(0)
  const listRef = useRef<HTMLDivElement>(null)
  const streamRef = useRef<HTMLDivElement>(null)
  const dateNavRef = useRef<HTMLElement>(null)
  const scrollLocked = useRef(false)
  const scrollLockTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const events = useMemo(() => journey?.events || [], [journey?.events])
  const days = useMemo(
    () =>
      Array.from(new Set(events.map((event) => event.date))).map((key) => ({
        key,
        first: events.find((event) => event.date === key)!.id,
      })),
    [events]
  )

  useEffect(() => {
    return () => {
      if (scrollLockTimer.current) clearTimeout(scrollLockTimer.current)
    }
  }, [])

  // Restore exact scroll offset when returning from a subpage or event details.
  useLayoutEffect(() => {
    if (listRef.current) {
      listRef.current.scrollTop = savedScrollTopRef.current
    }
  }, [savedScrollTopRef])

  // Realign @dnd-kit optimistically moved cards back behind their slot anchors.
  useLayoutEffect(() => {
    syncStreamCardsToSlots(streamRef.current, journey?.events)
  }, [journey?.events, sortReset])

  const centerActivePill = useCallback((dayKey: string) => {
    const nav = dateNavRef.current
    if (!nav) return
    const pill = nav.querySelector<HTMLElement>(
      `[data-day-pill="${CSS.escape(dayKey)}"]`
    )
    pill?.scrollIntoView({
      inline: "center",
      block: "nearest",
      behavior: "smooth",
    })
  }, [])

  const updateDay = useCallback(() => {
    const root = listRef.current
    if (!root || !events.length) return
    savedScrollTopRef.current = root.scrollTop
    if (scrollLocked.current) return

    if (root.scrollTop + root.clientHeight >= root.scrollHeight - 8) {
      const lastDate = events.at(-1)!.date
      if (ui.getState().activeDay !== lastDate) {
        ui.setState({ activeDay: lastDate })
        centerActivePill(lastDate)
      }
      return
    }

    const bounds = root.getBoundingClientRect()
    const readingLine = bounds.top + root.clientHeight * 0.28
    const elements = Array.from(
      root.querySelectorAll<HTMLElement>(
        "[data-record-id]:not([data-dnd-placeholder])"
      )
    )
    const activeEl =
      elements.find(
        (element) => element.getBoundingClientRect().bottom >= readingLine
      ) || elements.at(-1)
    const entry = events.find(
      (event) => event.id === activeEl?.dataset.recordId
    )
    if (entry && ui.getState().activeDay !== entry.date) {
      ui.setState({ activeDay: entry.date })
      centerActivePill(entry.date)
    }
  }, [centerActivePill, events, savedScrollTopRef, ui])

  const handleSelectDay = useCallback(
    (day: { key: string; first: string }) => {
      scrollLocked.current = true
      if (scrollLockTimer.current) clearTimeout(scrollLockTimer.current)
      scrollLockTimer.current = setTimeout(() => {
        scrollLocked.current = false
      }, 720)
      ui.setState({ activeDay: day.key })
      centerActivePill(day.key)
      const divider = listRef.current?.querySelector<HTMLElement>(
        `[data-date-divider="${CSS.escape(day.key)}"]`
      )
      const target = divider || document.getElementById(`record-${day.first}`)
      target?.scrollIntoView({
        block: "start",
        behavior: "smooth",
      })
      onFitDate(day.key)
    },
    [centerActivePill, onFitDate, ui]
  )

  return (
    <>
      <header className="journal-dates shrink-0">
        {header}
        <DateNavBar
          ui={ui}
          days={days}
          dateNavRef={dateNavRef}
          onSelectDay={handleSelectDay}
        />
      </header>

      <div
        ref={listRef}
        onScroll={updateDay}
        className="journal-list min-h-0 flex-1 overflow-y-auto overscroll-contain"
      >
        {error && (
          <div role="alert" className="my-3 text-sm text-coral">
            <p>{error}</p>
            <Button
              variant="secondary"
              size="sm"
              className="mt-2"
              onClick={() => void actions.load()}
            >
              重新读取
            </Button>
          </div>
        )}
        {conflict && (
          <p className="my-2.5 text-xs leading-5 text-walnut">
            旅程已有其他修改。重新读取后再继续，未保存输入保留在编辑窗中。
          </p>
        )}
        {panels.UploadBanner ? (
          <panels.UploadBanner
            canEdit={canEdit}
            onInspect={onInspectUploads}
          />
        ) : (
          <UploadStatusBanner
            uploads={uploads}
            canEdit={canEdit}
            onInspect={onInspectUploads}
          />
        )}

        {events.length === 0 && !loading ? (
          <div className="mt-4 rounded-3xl border border-dashed border-journal-line bg-journal-card px-5 py-10 text-center">
            <p className="font-editorial text-base font-bold text-journal-ink">
              这本游记还是空白页
            </p>
            {canEdit && (
              <div className="mt-4 flex justify-center gap-2">
                <button
                  type="button"
                  aria-label="在此处插入记录"
                  className="journal-gap-btn"
                  onClick={() => onInsert(null, "VISIT")}
                >
                  <Plus size={13} />
                  <span>记录</span>
                </button>
                <button
                  type="button"
                  aria-label="在此处插入交通"
                  className="journal-gap-btn journal-gap-btn--transit"
                  onClick={() => onInsert(null, "TRANSIT")}
                >
                  <Route size={13} />
                  <span>交通</span>
                </button>
              </div>
            )}
          </div>
        ) : (
          <div ref={streamRef} className="journal-stream">
            <DragDropProvider
              key={sortReset}
              plugins={(defaults) => [...defaults, cardAccessibility]}
              sensors={cardSensors}
              onDragStart={() => {
                mainRef.current?.setAttribute("data-dragging-card", "true")
              }}
              onDragEnd={(event) => {
                mainRef.current?.removeAttribute("data-dragging-card")
                const source = event.operation.source
                if (
                  event.canceled ||
                  !isSortable(source) ||
                  source.initialIndex === source.index ||
                  !journey ||
                  !isOwner
                ) {
                  requestAnimationFrame(() =>
                    syncStreamCardsToSlots(streamRef.current, journey?.events)
                  )
                  return
                }
                const keyboard =
                  event.operation.activatorEvent instanceof KeyboardEvent
                const remaining = journey.events.filter(
                  (entry) => entry.id !== source.id
                )
                const afterEventId =
                  source.index === 0
                    ? null
                    : remaining[source.index - 1]?.id || null
                void actions
                  .moveEvent(String(source.id), afterEventId)
                  .catch(() => setSortReset((value) => value + 1))
                  .finally(() => {
                    if (keyboard)
                      requestAnimationFrame(() =>
                        document
                          .getElementById(`record-${source.id}`)
                          ?.querySelector<HTMLButtonElement>(
                            ".journal-card-sort"
                          )
                          ?.focus({ preventScroll: true })
                      )
                  })
              }}
            >
              {events.map((entry, index) => {
                const prev = index > 0 ? events[index - 1]! : null
                const showDateDivider =
                  index === 0 || entry.date !== prev!.date
                return (
                  <Fragment key={entry.id}>
                    {showDateDivider && index > 0 && (
                      <GapSlot
                        afterEventId={prev!.id}
                        date={prev!.date}
                        canInsert={canEdit}
                        onInsert={onInsert}
                      />
                    )}
                    {showDateDivider && (
                      <div
                        className="journal-date-divider"
                        data-date-divider={entry.date}
                      >
                        <span>
                          {entry.date ? dateLabel(entry.date) : "待定"}
                        </span>
                      </div>
                    )}
                    <GapSlot
                      beforeRecordId={entry.id}
                      afterEventId={prev ? prev.id : null}
                      date={entry.date}
                      canInsert={canEdit}
                      onInsert={onInsert}
                    />
                    <EventCard
                      entry={entry}
                      weather={weather[entry.id]}
                      index={index}
                      selected={selected === entry.id}
                      canEdit={canEdit && entry.canEdit === true}
                      canRemove={canEdit && entry.canRemove === true}
                      canMove={isOwner}
                      moveDisabled={saving > 0 || conflict}
                      onReceipt={onReceipt}
                      onSelect={onSelect}
                      onExpand={onExpand}
                      onEdit={onEdit}
                      onRemove={onRemove}
                      onRead={onRead}
                    />
                  </Fragment>
                )
              })}
              {events.length > 0 && (
                <GapSlot
                  afterEventId={events.at(-1)!.id}
                  date={events.at(-1)!.date}
                  canInsert={canEdit}
                  onInsert={onInsert}
                />
              )}
            </DragDropProvider>
          </div>
        )}
      </div>
    </>
  )
}
