"use client"
import { useI18n } from "@/lib/i18n/react"

import {
  Fragment,
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MutableRefObject,
  type ReactNode,
} from "react"
import { useStore } from "zustand"
import { DragDropProvider } from "@dnd-kit/react"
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
import DateNavBar from "./DateNavBar"
import type { RecordingPanels } from "./types"
import UploadStatusBanner from "./UploadStatusBanner"
import { useDateScrollSpy } from "./useDateScrollSpy"
import {
  cardAccessibility,
  cardSensors,
  EmptyStreamState,
  GapSlot,
  handleStreamDragEnd,
  syncStreamCardsToSlots,
} from "./stream-dnd"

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
  onLocate,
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
  onLocate?: (eventId: string) => void
  onExpand: (eventId: string, index?: number) => void
  onEdit: (eventId: string) => void
  onRemove: (entry: JourneyEvent) => void
  onRead: (eventId: string) => void
  onReceipt: (eventId: string, assetId: string) => void
  onInspectUploads: (eventId: string) => void
}) {
  const { t, locale, localizeMessage } = useI18n()

  const selected = useStore(ui, (state) => state.selected)
  const skippedRevision = useStore(ui, (state) => state.skippedRevision)
  // Recording actions publish failures to the existing alert above the cards.
  const arrive = useCallback(
    (id: string) => {
      void actions.arrive(id).catch(() => undefined)
    },
    [actions]
  )
  const skip = useCallback(
    (id: string) => {
      void actions
        .skip(id)
        .then((revision) => ui.setState({ skippedRevision: revision }))
        .catch(() => undefined)
    },
    [actions, ui]
  )
  const accessibility = useMemo(() => cardAccessibility(t), [t])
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
            <p>{localizeMessage(error)}</p>
            <Button
              variant="secondary"
              size="sm"
              className="mt-2"
              onClick={() => void actions.load()}
            >
              {t("reload")}
            </Button>
          </div>
        )}
        {isOwner && skippedRevision === journey?.revision && (
          <div role="status" className="gap-3 py-2 text-sm flex items-center">
            {t("skippedStops")}{" "}
            <Button
              variant="ghost"
              size="sm"
              disabled={saving > 0 || conflict}
              onClick={() =>
                void actions.undo(skippedRevision).catch(() => {
                  /* The store displays the failure. */
                })
              }
            >
              {t("undoSkip")}
            </Button>
          </div>
        )}
        {conflict && (
          <p className="my-2.5 text-xs leading-5 text-walnut">
            {t("reloadJourneyHint")}
          </p>
        )}
        {panels.UploadBanner ? (
          <panels.UploadBanner canEdit={canEdit} onInspect={onInspectUploads} />
        ) : (
          <UploadStatusBanner
            uploads={uploads}
            canEdit={canEdit}
            onInspect={onInspectUploads}
          />
        )}

        {events.length === 0 && !loading ? (
          <EmptyStreamState canEdit={canEdit} onInsert={onInsert} />
        ) : (
          <div ref={streamRef} className="journal-stream">
            <DragDropProvider
              key={sortReset}
              plugins={(defaults) => [...defaults, accessibility]}
              sensors={cardSensors}
              onDragStart={() => {
                mainRef.current?.setAttribute("data-dragging-card", "true")
              }}
              onDragEnd={(event) => {
                mainRef.current?.removeAttribute("data-dragging-card")
                handleStreamDragEnd({
                  event,
                  journey,
                  isOwner,
                  stream: streamRef.current,
                  moveEvent: actions.moveEvent,
                  onResetSort: () => setSortReset((value) => value + 1),
                })
              }}
            >
              {events.map((entry, index) => {
                const prev = index > 0 ? events[index - 1]! : null
                const showDateDivider = index === 0 || entry.date !== prev!.date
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
                          {entry.date
                            ? dateLabel(entry.date, locale)
                            : t("tbd")}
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
                      onLocate={onLocate}
                      onExpand={onExpand}
                      onArrive={arrive}
                      onSkip={skip}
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
