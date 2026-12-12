"use client"
import { useI18n } from "@/lib/i18n/react"

import { PointerSensor, KeyboardSensor } from "@dnd-kit/react"
import {
  Accessibility,
  PointerActivationConstraints,
  type DragStartEvent,
  type DragOverEvent,
  type DragEndEvent,
} from "@dnd-kit/dom"
import { isSortable } from "@dnd-kit/react/sortable"
import { Plus, Route } from "lucide-react"
import type {
  EventContent,
  JourneyEvent,
  JourneySnapshot,
} from "@/modules/domain/contracts"
import type { RecordingActions } from "../../contracts"

export const cardSensors = [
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

export const cardAccessibility = (t: ReturnType<typeof useI18n>["t"]) =>
  Accessibility.configure({
    screenReaderInstructions: {
      draggable: t("dragInstructions"),
    },
    announcements: {
      dragstart: ({ operation: { source } }: DragStartEvent) =>
        isSortable(source)
          ? t("dragStarted", source.data.title, source.initialIndex + 1)
          : undefined,
      dragover: ({ operation: { source, target } }: DragOverEvent) =>
        isSortable(source) && isSortable(target) && source.id !== target.id
          ? t("dragOver", source.data.title, target.data.title)
          : undefined,
      dragend: ({ operation: { source }, canceled }: DragEndEvent) =>
        isSortable(source)
          ? canceled
            ? t("dragCancelled", source.data.title)
            : t("dropped", source.data.title, source.index + 1)
          : undefined,
    },
  })

export function syncStreamCardsToSlots(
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

export function handleStreamDragEnd({
  event,
  journey,
  isOwner,
  stream,
  moveEvent,
  onResetSort,
}: {
  event: DragEndEvent
  journey: JourneySnapshot | null
  isOwner: boolean
  stream: HTMLElement | null
  moveEvent: RecordingActions["moveEvent"]
  onResetSort: () => void
}) {
  const source = event.operation.source
  if (
    event.canceled ||
    !isSortable(source) ||
    source.initialIndex === source.index ||
    !journey ||
    !isOwner
  ) {
    requestAnimationFrame(() => syncStreamCardsToSlots(stream, journey?.events))
    return
  }
  const keyboard = event.operation.activatorEvent instanceof KeyboardEvent
  const remaining = journey.events.filter((entry) => entry.id !== source.id)
  const afterEventId =
    source.index === 0 ? null : remaining[source.index - 1]?.id || null
  void moveEvent(String(source.id), afterEventId)
    .catch(onResetSort)
    .finally(() => {
      if (keyboard)
        requestAnimationFrame(() =>
          document
            .getElementById(`record-${source.id}`)
            ?.querySelector<HTMLButtonElement>(".journal-card-sort")
            ?.focus({ preventScroll: true })
        )
    })
}

export function GapSlot({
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
  const { t } = useI18n()

  if (!canInsert)
    return <div className="h-2 shrink-0" data-before-record={beforeRecordId} />
  return (
    <div className="journal-gap-slot" data-before-record={beforeRecordId}>
      <div className="journal-gap-reveal">
        <button
          type="button"
          aria-label={t("insertEntryHere")}
          className="journal-gap-btn"
          onClick={() => onInsert(afterEventId, "VISIT", date)}
        >
          <Plus size={13} />
          <span>{t("entry")}</span>
        </button>
        <button
          type="button"
          aria-label={t("insertTransitHere")}
          className="journal-gap-btn journal-gap-btn--transit"
          onClick={() => onInsert(afterEventId, "TRANSIT", date)}
        >
          <Route size={13} />
          <span>{t("transit")}</span>
        </button>
      </div>
    </div>
  )
}

export function EmptyStreamState({
  canEdit,
  onInsert,
}: {
  canEdit: boolean
  onInsert: (
    afterEventId: string | null,
    category: EventContent["category"],
    date?: string
  ) => void
}) {
  const { t } = useI18n()

  return (
    <div className="mt-4 rounded-3xl border-journal-line bg-journal-card px-5 py-10 border border-dashed text-center">
      <p className="font-editorial text-base font-bold text-journal-ink">
        {t("yourJournalIsEmpty")}
      </p>
      {canEdit && (
        <div className="mt-4 gap-2 flex justify-center">
          <button
            type="button"
            aria-label={t("insertEntryHere")}
            className="journal-gap-btn"
            onClick={() => onInsert(null, "VISIT")}
          >
            <Plus size={13} />
            <span>{t("entry")}</span>
          </button>
          <button
            type="button"
            aria-label={t("insertTransitHere")}
            className="journal-gap-btn journal-gap-btn--transit"
            onClick={() => onInsert(null, "TRANSIT")}
          >
            <Route size={13} />
            <span>{t("transit")}</span>
          </button>
        </div>
      )}
    </div>
  )
}
