"use client"

import {
  Fragment,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MutableRefObject,
  type ReactNode,
} from "react"
import { useStore } from "zustand"
import { DragDropProvider } from "@dnd-kit/react"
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
import type { RecordingPanels } from "./types"
import UploadStatusBanner from "./UploadStatusBanner"
import { useDateScrollSpy } from "./useDateScrollSpy"
import {
  cardAccessibility,
  cardSensors,
  GapSlot,
  syncStreamCardsToSlots,
} from "./stream-dnd"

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
  const streamRef = useRef<HTMLDivElement>(null)
  const events = useMemo(() => journey?.events || [], [journey?.events])
  const days = useMemo(
    () =>
      Array.from(new Set(events.map((event) => event.date))).map((key) => ({
        key,
        first: events.find((event) => event.date === key)!.id,
      })),
    [events]
  )
  const { listRef, dateNavRef, onScroll, selectDay } = useDateScrollSpy({
    ui,
    events,
    savedScrollTopRef,
    onFitDate,
  })

  // Realign @dnd-kit optimistically moved cards back behind their slot anchors.
  useLayoutEffect(() => {
    syncStreamCardsToSlots(streamRef.current, journey?.events)
  }, [journey?.events, sortReset])

  return (
    <>
      <header className="journal-dates shrink-0">
        {header}
        <DateNavBar
          ui={ui}
          days={days}
          dateNavRef={dateNavRef}
          onSelectDay={selectDay}
        />
      </header>

      <div
        ref={listRef}
        onScroll={onScroll}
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
