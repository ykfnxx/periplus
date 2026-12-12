"use client"
import { useI18n } from "@/lib/i18n/react"

import { useState, type ReactNode } from "react"
import { ArrowLeft, PanelLeftClose, Plus, Waypoints } from "lucide-react"
import { Button } from "@/components/kumo/components/button/button"
import type {
  JourneySnapshot,
  JourneySummary,
} from "@/modules/domain/contracts"
import type { JourneyOpenRequest } from "../../contracts"
import type {
  EventWindowRequest,
  WorkbenchSubpage,
} from "../state/workbench-store"
import JourneyMenu from "./JourneyMenu"
import RecordingMenu from "./RecordingMenu"

export default function WorkbenchHeader({
  journey,
  selectedEventId,
  loading,
  canEdit,
  isOwner,
  shareDisabled,
  draftEntry,
  journeys,
  directoryError,
  onOpenDirectory,
  onRetryDirectory,
  onOpenJourney,
  onBack,
  onLeave,
  onOpenEditor,
  onPlan,
  modeTabs,
  planning = false,
  onFold,
  onOpenSubpage,
}: {
  journey: JourneySnapshot | null
  selectedEventId?: string
  loading: boolean
  canEdit: boolean
  isOwner: boolean
  shareDisabled: boolean
  draftEntry: ReactNode
  journeys: JourneySummary[]
  directoryError?: string | null
  onOpenDirectory?: () => void
  onRetryDirectory?: () => void
  onOpenJourney?: (id: string, request?: JourneyOpenRequest) => void
  onBack: () => void
  onLeave: (action: () => void) => void
  modeTabs?: ReactNode
  planning?: boolean
  onFold?: () => void
  onPlan?: () => void
  onOpenEditor: (request: EventWindowRequest) => void
  onOpenSubpage: (subpage: WorkbenchSubpage) => void
}) {
  const { t, path } = useI18n()

  const [directoryOpen, setDirectoryOpen] = useState(false)

  const title = (
    <div className="min-w-0 flex-1">
      {onOpenJourney ? (
        <JourneyMenu
          error={directoryError}
          onRetry={onRetryDirectory}
          title={journey?.title || t("journalTitle")}
          journeys={journeys}
          open={directoryOpen}
          onOpenChange={(open) => {
            setDirectoryOpen(open)
            if (open) onOpenDirectory?.()
          }}
          onOpen={(id) => onLeave(() => onOpenJourney(id))}
          onCreate={() => onLeave(onBack)}
        />
      ) : (
        <h1 className="text-lg font-bold truncate">
          {journey?.title || t("journalTitle")}
        </h1>
      )}
    </div>
  )
  return (
    <>
      {modeTabs && (
        <div className="planning-switchbar">
          <button
            type="button"
            className="planning-fold"
            aria-label={t("collapsePanel")}
            onClick={onFold}
          >
            <PanelLeftClose size={17} />
          </button>
          {title}
          {modeTabs}
        </div>
      )}
      {!planning && (
        <div className="journal-heading min-w-0 gap-1 flex items-center">
          <Button
            variant="ghost"
            shape="square"
            className="shrink-0 text-journal-muted!"
            aria-label={t("backToAllJourneys")}
            onClick={() => onLeave(onBack)}
          >
            <ArrowLeft size={16} />
          </Button>
          {modeTabs ? <span className="flex-1" /> : title}
          {canEdit && journey && onPlan && (
            <Button
              variant="ghost"
              size="sm"
              id="open-planning"
              aria-label={t("plan")}
              onClick={onPlan}
            >
              <Waypoints size={17} />
            </Button>
          )}
          {draftEntry}
          {canEdit && (
            <Button
              variant="primary"
              shape="square"
              className="journal-write shrink-0"
              title={t("addEntry")}
              disabled={!journey || loading}
              aria-label={t("addEntry")}
              onClick={() =>
                onOpenEditor({
                  eventId: null,
                  afterEventId: journey?.events.at(-1)?.id || null,
                })
              }
            >
              <Plus size={16} />
            </Button>
          )}
          {canEdit && journey && (
            <RecordingMenu
              onReceipt={() =>
                onOpenSubpage({ kind: "receipt-import", eventId: null })
              }
              onMembers={() => onOpenSubpage({ kind: "members" })}
              shareDisabled={shareDisabled}
              onShare={
                isOwner
                  ? () => {
                      window.location.assign(
                        path(
                          `/journeys/${encodeURIComponent(journey.id)}/share${
                            selectedEventId
                              ? `?event=${encodeURIComponent(selectedEventId)}`
                              : ""
                          }`
                        )
                      )
                    }
                  : undefined
              }
              onSettings={
                isOwner ? () => onOpenSubpage({ kind: "settings" }) : undefined
              }
            />
          )}
        </div>
      )}
    </>
  )
}
