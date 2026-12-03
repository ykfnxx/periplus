"use client"
import { useCallback, useMemo, type ComponentProps } from "react"
import dynamic from "next/dynamic"
import { useStore } from "zustand"
import { useShallow } from "zustand/react/shallow"
import type { RecordingStore } from "../application/recording-session"
import { createRecordingActions } from "../application/recording-actions"
import { createReceiptActions } from "../application/receipts"
import RecordingWorkbench, {
  type RecordingPanels,
} from "../ui/workbench/RecordingWorkbench"
import { UploadStatusBanner } from "../ui/workbench/EventStreamList"
import DraftEntry from "./DraftEntry"
import RevisionReload from "./RevisionReload"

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
  | "snapshot"
  | "actions"
  | "panels"
  | "draftEntry"
  | "hasActiveUploads"
  | "hasPendingUploadsForEvent"
> & { userId: string; store: RecordingStore }) {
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
  const panels = useMemo<RecordingPanels>(() => {
    const receipts = createReceiptActions(store)
    return {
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
  }, [store, userId])
  return (
    <RecordingWorkbench
      {...props}
      snapshot={snapshot}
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
