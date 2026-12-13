"use client"
import { useEncounters } from "./useEncounters"
import { useI18n } from "@/lib/i18n/react"
import { useCallback, useEffect, useMemo, type ComponentProps } from "react"
import dynamic from "next/dynamic"
import { useStore } from "zustand"
import { useShallow } from "zustand/react/shallow"
import { createPlanningState } from "@/modules/agent/application/planning-state"
import { createPlanningSession } from "@/modules/agent/application/planning-session"
import { planningApi } from "@/modules/agent/adapters/planning-api"
import type { RecordingStore } from "../application/recording-session"
import { createRecordingActions } from "../application/recording-actions"
import { createReceiptActions } from "../application/receipts"
import RecordingWorkbench, {
  type RecordingPanels,
} from "../ui/workbench/RecordingWorkbench"
import UploadStatusBanner from "../ui/workbench/UploadStatusBanner"
import DraftEntry from "./DraftEntry"
import RevisionReload from "./RevisionReload"

const PlanningController = dynamic(
  () => import("@/modules/agent/react/PlanningController"),
  { ssr: false }
)
const EventEditor = dynamic(() => import("./EventEditorController"), {
  ssr: false,
})
const PhotoPanel = dynamic(() => import("./PhotoController"), {
  ssr: false,
})
const ReceiptDetails = dynamic(() => import("./ReceiptDetailsController"), {
  ssr: false,
})
const ReceiptImport = dynamic(() => import("./ReceiptController"), {
  ssr: false,
})
const JourneyMembers = dynamic(() => import("./MembersController"), {
  ssr: false,
})

const idlePlanner = createPlanningState()
const emptyUploads: never[] = []

function StoreUploadBanner({
  store,
  canEdit,
  onInspect,
}: {
  store: RecordingStore
  canEdit: boolean
  onInspect: (eventId: string) => void
}) {
  const uploads = useStore(store, (state) => state.uploads)
  return (
    <UploadStatusBanner
      uploads={uploads}
      canEdit={canEdit}
      onInspect={onInspect}
    />
  )
}

export default function RecordingController({
  userId,
  store,
  ...props
}: Omit<
  ComponentProps<typeof RecordingWorkbench>,
  | "encounters"
  | "snapshot"
  | "actions"
  | "panels"
  | "draftEntry"
  | "hasActiveUploads"
  | "hasPendingUploadsForEvent"
> & { userId: string; store: RecordingStore }) {
  const { t } = useI18n()
  const encounters = useEncounters(userId)
  const { journey, weather, loading, error, conflict, saving, hasUploads } =
    useStore(
      store,
      useShallow(
        ({ journey, weather, loading, error, conflict, saving, uploads }) => ({
          journey,
          weather,
          loading,
          error,
          conflict,
          saving,
          hasUploads: uploads.length > 0,
        })
      )
    )
  const snapshot = useMemo(
    () => ({
      journey,
      weather,
      loading,
      error,
      conflict,
      saving,
      uploads: emptyUploads,
    }),
    [journey, weather, loading, error, conflict, saving]
  )
  const hasPendingUploadsForEvent = useCallback(
    (eventId: string) =>
      store.getState().uploads.some((upload) => upload.eventId === eventId),
    [store]
  )
  const actions = useMemo(() => createRecordingActions(store), [store])
  const journeyId = journey?.id
  const planner = useMemo(
    () =>
      journeyId
        ? createPlanningSession(
            journeyId,
            planningApi,
            async () => {
              await store.getState().load()
              if (store.getState().directory.loaded)
                void store.getState().loadDirectory()
            },
            () =>
              store
                .getState()
                .journey?.events.filter((event) => event.stage === "PLANNED")
                .map((event) => event.id) ?? []
          )
        : null,
    [journeyId, store]
  )
  useEffect(() => () => planner?.dispose(), [planner])
  const planningDisplay = useStore(
    planner?.state ?? idlePlanner,
    useShallow((s) => ({
      preview: s.mapPreview,
      pulse: s.mapPulse,
      animation: s.routeAnimateKey,
      pending: s.pendingOptionsCount,
      added: s.addedStopsCount,
      busy: s.phase === "sending" || s.adopting,
    }))
  )
  const panels = useMemo<RecordingPanels>(() => {
    const receipts = createReceiptActions(store, t("receipt"))
    return {
      Planning: ({ journey, onClose, onOpen, onViewItinerary }) =>
        planner && (
          <PlanningController
            session={planner}
            revision={journey.revision}
            canUndo={journey.role === "OWNER" && !store.getState().saving}
            canUndoSelection={!store.getState().saving}
            onUndo={actions.undo}
            onClose={onClose}
            onOpen={onOpen}
            onViewItinerary={onViewItinerary}
            edits={actions.planEdits}
          />
        ),
      EventEditor: (panelProps) => (
        <EventEditor {...panelProps} store={store} userId={userId} />
      ),
      PhotoPanel: (panelProps) => <PhotoPanel {...panelProps} store={store} />,
      ReceiptDetails: ({ canEdit, ...panelProps }) => (
        <ReceiptDetails {...panelProps} store={canEdit ? store : undefined} />
      ),
      ReceiptImport: (panelProps) => (
        <ReceiptImport
          {...panelProps}
          {...receipts}
          revisionNotice={<RevisionReload store={store} />}
        />
      ),
      JourneyMembers: (panelProps) => (
        <JourneyMembers {...panelProps} store={store} />
      ),
      RevisionReload: () => <RevisionReload store={store} />,
      UploadBanner: (bannerProps) => (
        <StoreUploadBanner {...bannerProps} store={store} />
      ),
    }
  }, [store, userId, actions, planner, t])
  return (
    <RecordingWorkbench
      {...props}
      snapshot={snapshot}
      encounters={encounters}
      planningDisplay={planningDisplay}
      onReadPlan={planner?.markSeen}
      onClearPreview={planner?.clearPreview}
      hasActiveUploads={hasUploads}
      hasPendingUploadsForEvent={hasPendingUploadsForEvent}
      actions={actions}
      panels={panels}
      draftEntry={
        <DraftEntry
          userId={userId}
          journeys={
            props.directoryLoaded &&
            !props.directoryLoading &&
            !props.directoryError &&
            props.onOpenJourney
              ? props.journeys
              : undefined
          }
        />
      }
    />
  )
}
