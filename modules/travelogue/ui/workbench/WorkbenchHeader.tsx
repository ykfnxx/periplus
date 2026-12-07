"use client"

import { useState, type ReactNode } from "react"
import { ArrowLeft, Plus } from "lucide-react"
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
  onOpenEditor: (request: EventWindowRequest) => void
  onOpenSubpage: (subpage: WorkbenchSubpage) => void
}) {
  const [directoryOpen, setDirectoryOpen] = useState(false)

  return (
    <div className="journal-heading flex min-w-0 items-center gap-1">
      <Button
        variant="ghost"
        shape="square"
        className="shrink-0 text-journal-muted!"
        aria-label="返回全部游记"
        onClick={() => onLeave(onBack)}
      >
        <ArrowLeft size={16} />
      </Button>
      <div className="min-w-0 flex-1">
        {onOpenJourney ? (
          <JourneyMenu
            error={directoryError}
            onRetry={onRetryDirectory}
            title={journey?.title || "游记"}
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
          <h1 className="truncate text-lg font-bold">
            {journey?.title || "游记"}
          </h1>
        )}
      </div>
      {canEdit && journey && (
        <Button
          variant="ghost"
          size="sm"
          id="open-planning"
          onClick={() => onOpenSubpage({ kind: "planning" })}
        >
          规划
        </Button>
      )}
      {draftEntry}
      {canEdit && (
        <Button
          variant="primary"
          shape="square"
          className="journal-write shrink-0"
          title="添加记录"
          disabled={!journey || loading}
          aria-label="添加记录"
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
          onAgents={() =>
            window.location.assign(
              `/journeys/${encodeURIComponent(journey.id)}/agents`
            )
          }
          onReceipt={() =>
            onOpenSubpage({ kind: "receipt-import", eventId: null })
          }
          onMembers={() => onOpenSubpage({ kind: "members" })}
          shareDisabled={shareDisabled}
          onShare={
            isOwner
              ? () => {
                  window.location.assign(
                    `/journeys/${encodeURIComponent(journey.id)}/share${
                      selectedEventId
                        ? `?event=${encodeURIComponent(selectedEventId)}`
                        : ""
                    }`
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
  )
}
