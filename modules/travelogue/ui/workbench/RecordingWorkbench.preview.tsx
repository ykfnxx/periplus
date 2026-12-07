"use client"
import { useState } from "react"
import RecordingWorkbench, { type RecordingPanels } from "./RecordingWorkbench"
import EventEditor from "../events/EventEditor"
import PhotoPanel from "../photos/PhotoPanel"
import ReceiptDetails from "../receipts/ReceiptDetails"
import ReceiptImport from "../receipts/ReceiptImport"
import JourneyMembers from "../collaboration/JourneyMembers"
import DraftEntry from "../drafts/DraftEntry"
import { eventContent } from "../../model/event-draft"
import type { RecordUpload } from "../../contracts"
import {
  previewEvent,
  previewJourney,
  type PreviewVariant,
} from "./fixtures.preview"

const previewEvents = [
  previewEvent,
  {
    ...previewEvent,
    id: "preview-meal",
    title: "楼外楼午茶",
    body: "桂花龙井配荷叶包，窗外湖面起了微风。",
    category: "MEAL" as const,
    time: "12:30",
    location: {
      name: "孤山路",
      address: "杭州",
      city: "杭州",
      coordinates: {
        lng: 120.145,
        lat: 30.253,
        coordinateSystem: "WGS84" as const,
      },
    },
  },
  {
    ...previewEvent,
    id: "preview-transit",
    title: "",
    body: "靠窗看钱塘江晚霞。",
    category: "TRANSIT" as const,
    date: "2026-11-15",
    time: "17:10",
    photos: [],
    transit: {
      fromName: "杭州东站",
      toName: "上海虹桥站",
      transportMode: "TRAIN" as const,
      line: "G7302",
      durationText: "48 分钟",
    },
  },
]

const sampleJourney = {
  ...previewJourney,
  events: previewEvents,
}

export default function RecordingWorkbenchPreview({
  variant,
}: {
  variant: PreviewVariant
}) {
  const [journey] = useState(sampleJourney)
  const [uploads, setUploads] = useState<RecordUpload[]>(() =>
    variant === "busy" || variant === "error"
      ? [
          {
            id: "u-1",
            eventId: previewEvent.id,
            file: new File(
              [
                '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="250"><rect width="400" height="250" fill="#dfe6e3"/><path d="M0 170L120 70L240 190L320 110L400 170V250H0" fill="#4a7c59"/><circle cx="310" cy="52" r="24" fill="#d4a574"/></svg>',
              ],
              "westlake.jpg",
              { type: "image/svg+xml" }
            ),
            name: "westlake.jpg",
            status: variant === "error" ? "failed" : "uploading",
            phase: variant === "error" ? undefined : "uploading",
            progress: variant === "error" ? 0 : 64,
            error: variant === "error" ? "网络中断，请重试" : undefined,
          },
        ]
      : []
  )

  const panels: RecordingPanels = {
    EventEditor: ({ request, onClose, onSaved, onPickLocation }) => {
      const entry = journey.events.find((e) => e.id === request.eventId)
      const [draft, setDraft] = useState(() => eventContent(entry))
      const [files, setFiles] = useState<File[]>([])
      return (
        <EventEditor
          entry={entry}
          draft={draft}
          files={files}
          busy={false}
          pendingSave={false}
          error={null}
          status=""
          dirty={false}
          uploads={uploads}
          saving={0}
          onChange={setDraft}
          onFiles={setFiles}
          onSave={async () => onSaved(entry?.id || previewEvent.id)}
          revisionNotice={null}
          onClose={onClose}
          onPickLocation={async () => {
            const location = await onPickLocation(draft.location)
            if (location !== undefined)
              setDraft((current) => ({ ...current, location }))
          }}
          onPickTransitLocation={async (which) => {
            const locationKey = `${which}Location` as const
            const nameKey = `${which}Name` as const
            const location = await onPickLocation(
              draft.transit![locationKey] ?? null,
              which
            )
            if (location === undefined) return
            setDraft((current) => ({
              ...current,
              transit: {
                ...current.transit!,
                [locationKey]: location,
                [nameKey]: current.transit![nameKey] || location?.name || "",
              },
            }))
          }}
          renderPhotos={({ eventId, onDirtyChange, onClose: closePhotos }) => (
            <PhotoPanel
              journey={journey}
              eventId={eventId}
              uploads={uploads}
              revisionNotice={null}
              onDirtyChange={onDirtyChange}
              onClose={closePhotos}
              actions={{
                reorder: async () => {},
                cover: async () => {},
                remove: async () => {},
                move: async () => {},
                location: async () => {},
                add: () => {},
                retry: () => {},
                discard: (id) =>
                  setUploads((items) => items.filter((item) => item.id !== id)),
              }}
            />
          )}
        />
      )
    },
    PhotoPanel: ({ eventId, subpage, onDirtyChange, onClose }) => (
      <PhotoPanel
        subpage={subpage}
        journey={journey}
        eventId={eventId}
        uploads={uploads}
        revisionNotice={null}
        onDirtyChange={onDirtyChange}
        onClose={onClose}
        actions={{
          reorder: async () => {},
          cover: async () => {},
          remove: async () => {},
          move: async () => {},
          location: async () => {},
          add: () => {},
          retry: () => {},
          discard: (id) =>
            setUploads((items) => items.filter((item) => item.id !== id)),
        }}
      />
    ),
    ReceiptDetails: ({ receipt, onClose }) => (
      <ReceiptDetails receipt={receipt} onClose={onClose} />
    ),
    ReceiptImport: ({ events, initialEventId, onClose, onSaved }) => (
      <ReceiptImport
        events={events}
        initialEventId={initialEventId}
        file={null}
        review={null}
        busy={null}
        error={null}
        onChoose={() => {}}
        onRecognize={async () => {}}
        onSubmit={async () => undefined}
        onChange={() => {}}
        onClose={onClose}
        onSaved={onSaved}
      />
    ),
    JourneyMembers: ({ title, owner, onClose }) => (
      <JourneyMembers
        title={title}
        owner={owner}
        members={[
          {
            role: "OWNER",
            joinedAt: journey.createdAt,
            user: { userId: "preview-user", name: "预览作者", image: null },
          },
        ]}
        invitations={[]}
        created={null}
        loading={false}
        busy={false}
        error={null}
        nowMs={0}
        onLoad={async () => {}}
        onCreate={async () => undefined}
        onRevoke={async () => false}
        onClose={onClose}
      />
    ),
    RevisionReload: () => null,
  }

  return (
    <RecordingWorkbench
      snapshot={{
        journey: variant === "empty" ? { ...journey, events: [] } : journey,
        weather: {},
        loading: false,
        error: null,
        conflict: variant === "conflict",
        saving: 0,
        uploads,
      }}
      actions={{
        load: async () => {},
        removeEvent: async () => {},
        moveEvent: async () => {},
        arrive: async () => {}, skip: async () => 2, undo: async () => {}, readRevision: async () => journey,
        saveJourney: async () => {},
      }}
      panels={panels}
      draftEntry={<DraftEntry count={1} error={false} onOpen={() => {}} />}
      journeys={[
        {
          id: journey.id,
          ownerId: journey.ownerId,
          role: journey.role,
          revision: journey.revision,
          title: journey.title,
          description: journey.description,
          status: journey.status,
          planBaselineRevision: journey.planBaselineRevision,
          visibility: journey.visibility,
          coverUrl: null,
          eventCount: journey.events.length,
          photoCount: 2,
          startDate: "2026-11-14",
          endDate: "2026-11-15",
          createdAt: journey.createdAt,
          updatedAt: journey.updatedAt,
        },
      ]}
      onOpenJourney={() => {}}
      onBack={() => {}}
      mapPreview={({ picking, placePin }) => (
        <div
          aria-label="预览地图"
          className="relative h-full w-full bg-map-land"
        >
          {picking && (
            <button
              type="button"
              className="px-3 py-1 text-sm absolute top-1/3 left-[62%] -translate-x-1/2 rounded-full bg-journal-card text-journal-ink shadow-journal-card"
              onClick={() =>
                placePin({ lat: 30.2608, lng: 120.1503 }, "断桥残雪")
              }
            >
              断桥残雪
            </button>
          )}
        </div>
      )}
    />
  )
}
