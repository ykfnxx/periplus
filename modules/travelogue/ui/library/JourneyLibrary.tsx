"use client"
import type { EncounterPanel } from "../../contracts"
import { Globe, Lock } from "lucide-react"
import EncounterReader from "../encounters/EncounterReader"
import SavedJourneys from "../encounters/SavedJourneys"
import { useI18n } from "@/lib/i18n/react"
import LanguageSwitch from "@/lib/i18n/LanguageSwitch"

import { useMemo, useState, type CSSProperties, type ReactNode } from "react"
import dynamic from "next/dynamic"
import Link from "next/link"
import { Popover } from "@base-ui/react/popover"
import {
  ArrowLeft,
  BookOpen,
  Images,
  KeyRound,
  LogOut,
  Pencil,
  Plus,
  Settings,
} from "lucide-react"
import { Button } from "@/components/kumo/components/button/button"
import { Input } from "@/components/kumo/components/input/input"
import type {
  JourneySummary,
  MapPhoto as AtlasPhoto,
} from "@/modules/domain/contracts"
import type { JourneyOpenRequest } from "../../contracts"
import { atlasViewStore } from "../state/atlas-view-store"
import { recordingCoordinateToMap } from "@/modules/domain/coordinates"
import { dateLabel } from "@/modules/domain/formatting"
import type { RecordMapPoint, RecordMapRequest } from "../map/RecordMap"
import type { MapPhoto } from "../map/usePhotoMapLayer"
import useRecordingViewport from "../workbench/useRecordingViewport"
import MapControls from "../map/MapControls"
import { useConfirmation } from "../../../../components/ui/Modal"
import ResizableMapPanel, {
  MOBILE_PARTIAL_SHEET_RATIO,
  mobileSheetHeight,
  resolveMobileSheetSnap,
} from "../workbench/ResizableMapPanel"

const RecordMap = dynamic(() => import("../map/RecordMap"), { ssr: false })
const PhotoViewer = dynamic(() => import("../photos/PhotoViewer"), {
  ssr: false,
})

export type JourneyLibraryItem = JourneySummary
const emptyPhotos: AtlasPhoto[] = []
const emptyPoints: RecordMapPoint[] = []

function journeyDateRange(
  item: JourneySummary,
  locale: ReturnType<typeof useI18n>["locale"]
) {
  if (item.startDate && item.endDate) {
    return item.startDate === item.endDate
      ? dateLabel(item.startDate, locale)
      : `${dateLabel(item.startDate, locale)} – ${dateLabel(item.endDate, locale)}`
  }
  if (item.startDate) return dateLabel(item.startDate, locale)
  return null
}

export default function JourneyLibrary({
  encounters,
  account,
  draftEntry,
  onSignOut,
  journeys,
  photos = emptyPhotos,
  loading,
  error,
  onCreate,
  onOpen,
  onRename,
  onRetry,
  developerMode = false,
}: {
  encounters?: EncounterPanel
  account?: { name?: string; email?: string }
  draftEntry: ReactNode
  onSignOut: () => Promise<void>
  journeys: JourneyLibraryItem[]
  photos?: AtlasPhoto[]
  loading: boolean
  error: string | null
  onCreate: (title: string, request?: JourneyOpenRequest) => Promise<void>
  onOpen: (id: string, request?: JourneyOpenRequest) => void
  onRename: (id: string, title: string) => Promise<void>
  onRetry: () => void
  developerMode?: boolean
}) {
  const { t, locale, path, localizeMessage } = useI18n()

  const { desktop, height, width } = useRecordingViewport()
  const [panelWidth, setPanelWidth] = useState(428)
  const [sheetRatio, setSheetRatio] = useState(MOBILE_PARTIAL_SHEET_RATIO)
  const [sheetObscuringTop, setSheetObscuringTop] = useState(false)
  const [initialViewport] = useState(() => atlasViewStore.getState().viewport)
  const [destination, setDestination] = useState<JourneyOpenRequest | null>(
    null
  )
  const [viewer, setViewer] = useState<string[] | null>(null)
  const [savedTab, setSavedTab] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [signingOut, setSigningOut] = useState(false)
  const [form, setForm] = useState<{
    id?: string
    title: string
    initial: string
    request?: JourneyOpenRequest
  } | null>(null)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [mapRequest, setMapRequest] = useState<RecordMapRequest | null>(null)
  const [hoveredJourneyId, setHoveredJourneyId] = useState<string | null>(null)
  const { ask, confirmation } = useConfirmation()

  const items = useMemo(
    () =>
      photos.map((photo) => ({
        ...photo,
        id: `${photo.journeyId}:${photo.eventId}:${photo.assetId}`,
        inherited: false,
        coordinate: photo.location?.coordinates
          ? recordingCoordinateToMap(photo.location.coordinates)
          : null,
      })),
    [photos]
  )
  const mapPhotos = useMemo(
    () =>
      items.filter(
        (photo): photo is (typeof items)[number] & MapPhoto =>
          photo.coordinate !== null
      ),
    [items]
  )
  const byId = useMemo(
    () => new Map(items.map((photo) => [photo.id, photo])),
    [items]
  )
  const viewerPhotos =
    viewer?.flatMap((id) => (byId.has(id) ? [byId.get(id)!] : [])) || []

  const sheetHeight = mobileSheetHeight(height, sheetRatio)
  const insets = useMemo(
    () =>
      desktop
        ? {
            left: Math.min(width * 0.65, panelWidth + 44),
            right: 64,
            top: 40,
            bottom: 28,
          }
        : { left: 24, right: 60, top: 48, bottom: sheetHeight + 16 },
    [desktop, width, panelWidth, sheetHeight]
  )

  const create = (request?: JourneyOpenRequest) => {
    setFormError(null)
    setForm({ title: "", initial: "", request })
  }

  const closeForm = async () => {
    if (saving) return
    if (form && form.title !== form.initial && !(await ask(t("discardName"))))
      return
    setForm(null)
    setFormError(null)
  }

  const panel =
    encounters && !viewer && !form && !destination
      ? {
          ...encounters,
          open: (story: Parameters<EncounterPanel["open"]>[0]) => {
            setSheetRatio(MOBILE_PARTIAL_SHEET_RATIO)
            encounters.open(story)
          },
        }
      : undefined
  return (
    <main
      className="journal-workbench journal-library inset-0 fixed isolate overflow-hidden bg-map-land text-journal-ink"
      style={
        {
          "--journal-map-bottom": !desktop ? `${sheetHeight}px` : "0px",
          "--journal-map-left": desktop ? `${panelWidth + 36}px` : "4px",
        } as CSSProperties
      }
    >
      <div className="inset-0 absolute">
        <RecordMap
          encounters={panel}
          points={emptyPoints}
          initialViewport={initialViewport}
          onViewport={(viewport) => atlasViewStore.setState({ viewport })}
          photos={mapPhotos}
          highlightedJourneyId={hoveredJourneyId}
          insets={insets}
          request={mapRequest}
          onOpenPhotos={setViewer}
          onAddAtLocation={
            !loading && !error && !panel?.selected
              ? (location) => {
                  const req: JourneyOpenRequest = { add: true, location }
                  if (!journeys.length) create(req)
                  else if (journeys.length === 1) onOpen(journeys[0].id, req)
                  else {
                    setDestination(req)
                    if (
                      !desktop &&
                      resolveMobileSheetSnap(sheetRatio) === "collapsed"
                    )
                      setSheetRatio(MOBILE_PARTIAL_SHEET_RATIO)
                  }
                }
              : undefined
          }
        />
      </div>

      <MapControls
        encounters={panel}
        canFit={mapPhotos.length > 0}
        hidden={
          !desktop &&
          (resolveMobileSheetSnap(sheetRatio) === "full" || sheetObscuringTop)
        }
        onRequest={(type) =>
          setMapRequest((current) => ({ id: (current?.id || 0) + 1, type }))
        }
      />

      <ResizableMapPanel
        overlay={
          panel?.selected && (
            <EncounterReader key={panel.selected.id} panel={panel} />
          )
        }
        width={panelWidth}
        onWidth={setPanelWidth}
        sheetRatio={sheetRatio}
        onSheetRatio={setSheetRatio}
        onObscuringTopChange={setSheetObscuringTop}
      >
        {form ? (
          <div className="journal-subpage">
            <header className="journal-subpage-header">
              <div className="min-w-0 gap-2 flex items-center">
                <Button
                  variant="ghost"
                  shape="square"
                  aria-label={t("backToLibrary")}
                  disabled={saving}
                  onClick={() => void closeForm()}
                >
                  <ArrowLeft size={16} />
                </Button>
                <h1 className="text-lg font-bold truncate font-editorial">
                  {form.id ? t("journeyName") : t("newJourney")}
                </h1>
              </div>
            </header>
            <div className="journal-subpage-body">
              <form
                className="space-y-4 rounded-2xl p-4 border border-journal-line bg-journal-card shadow-journal-card"
                onSubmit={async (event) => {
                  event.preventDefault()
                  if (!form.title.trim()) {
                    setFormError(t("nameYourJourney"))
                    return
                  }
                  setSaving(true)
                  setFormError(null)
                  try {
                    if (form.id) await onRename(form.id, form.title.trim())
                    else await onCreate(form.title.trim(), form.request)
                    setForm(null)
                  } catch (cause) {
                    setFormError(
                      cause instanceof Error
                        ? cause.message
                        : t("saveFailedRetry")
                    )
                  } finally {
                    setSaving(false)
                  }
                }}
              >
                <Input
                  label={t("journeyName")}
                  value={form.title}
                  onChange={(event) =>
                    setForm({ ...form, title: event.target.value })
                  }
                  maxLength={200}
                  placeholder={t("journeyExample")}
                  disabled={saving}
                />
                {formError && (
                  <p role="alert" className="text-sm text-coral">
                    {localizeMessage(formError)}
                  </p>
                )}
                <div className="flex justify-end">
                  <Button variant="primary" type="submit" loading={saving}>
                    {form.id
                      ? t("save")
                      : form.request?.plan
                        ? t("planLibrary")
                        : t("startWriting")}
                  </Button>
                </div>
              </form>
            </div>
          </div>
        ) : (
          <>
            <header className="journal-dates gap-1.5 flex shrink-0 items-center">
              <h1 className="min-w-0 text-xl font-bold flex-1 truncate font-editorial text-journal-ink">
                {destination ? t("chooseAJourney") : t("library")}
              </h1>
              {destination && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setDestination(null)}
                >
                  {t("cancel")}
                </Button>
              )}
              {!destination && (
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={loading || !!error}
                  onClick={() => create({ plan: true })}
                >
                  {t("planLibrary")}
                </Button>
              )}
              {draftEntry}
              {items.length > 0 && (
                <Button
                  variant="ghost"
                  shape="square"
                  aria-label={t("viewAllPhotos")}
                  title={t("viewAllPhotos")}
                  onClick={() => setViewer(items.map((item) => item.id))}
                >
                  <Images size={17} />
                </Button>
              )}
              <Button
                variant="primary"
                shape="square"
                className="journal-write shrink-0"
                aria-label={t("newJournal")}
                title={t("newJournal")}
                disabled={loading || !!error}
                onClick={() => create(destination || undefined)}
              >
                <Plus size={16} />
              </Button>
              <Popover.Root open={settingsOpen} onOpenChange={setSettingsOpen}>
                <Popover.Trigger
                  render={
                    <Button
                      variant="ghost"
                      shape="square"
                      aria-label={t("accountSettings")}
                    />
                  }
                >
                  <Settings size={17} />
                </Popover.Trigger>
                <Popover.Portal>
                  <Popover.Positioner
                    side="bottom"
                    align="end"
                    sideOffset={8}
                    collisionPadding={12}
                    className="z-30"
                  >
                    <Popover.Popup className="journal-directory w-56 gap-1 rounded-2xl p-2.5 flex flex-col border border-journal-line bg-journal-card shadow-journal outline-none">
                      <div className="px-2.5 pt-1 pb-2 border-b border-journal-line">
                        <p className="text-sm font-semibold truncate text-journal-ink">
                          {account?.name || t("currentAccount")}
                        </p>
                        {account?.email && (
                          <p className="text-xs truncate text-journal-muted">
                            {account.email}
                          </p>
                        )}
                      </div>
                      <LanguageSwitch menu />
                      <Link
                        href={path("/docs/welcome")}
                        className="min-h-11 gap-2.5 px-3 text-sm font-medium flex items-center hover:text-journal-accent focus-visible:outline-journal-accent"
                      >
                        <BookOpen size={16} />
                        {t("docs")}
                      </Link>
                      {!developerMode && (
                        <Link
                          href={path("/settings/agents")}
                          className="min-h-11 gap-2.5 px-3 text-sm font-medium flex items-center hover:text-journal-accent focus-visible:outline-journal-accent"
                        >
                          <KeyRound size={16} />
                          {t("externalAgents")}
                        </Link>
                      )}
                      <Button
                        variant="ghost"
                        disabled={signingOut}
                        className="gap-2.5! justify-start! text-coral!"
                        onClick={async () => {
                          setSigningOut(true)
                          try {
                            await onSignOut()
                          } finally {
                            setSigningOut(false)
                          }
                        }}
                      >
                        <LogOut size={16} />
                        {t("signOut")}
                      </Button>
                    </Popover.Popup>
                  </Popover.Positioner>
                </Popover.Portal>
              </Popover.Root>
            </header>

            {panel && (
              <div className="gap-6 px-5 flex shrink-0 border-b border-journal-canvas-line">
                {[false, true].map((saved) => (
                  <button
                    key={String(saved)}
                    aria-pressed={savedTab === saved}
                    className="py-2 aria-pressed:font-semibold border-b-2 border-transparent text-journal-muted aria-pressed:border-journal-ink aria-pressed:text-journal-ink"
                    onClick={() => setSavedTab(saved)}
                  >
                    {saved ? t("savedTab") : t("mineTab")}{" "}
                    <small className="ml-1 tabular-nums">
                      {saved ? panel.bookmarks.length : journeys.length}
                    </small>
                  </button>
                ))}
              </div>
            )}
            {savedTab && panel ? (
              <SavedJourneys panel={panel} />
            ) : (
              <div className="journal-list min-h-0 flex-1 overflow-y-auto overscroll-contain">
                {error && (
                  <div
                    role="alert"
                    className="my-3 rounded-2xl p-4 text-sm border border-journal-line bg-journal-card text-coral"
                  >
                    <p>{localizeMessage(error)}</p>
                    <Button
                      variant="secondary"
                      className="mt-2"
                      onClick={onRetry}
                    >
                      {t("retry")}
                    </Button>
                  </div>
                )}

                {!loading && !error && journeys.length === 0 && (
                  <div className="mt-3 rounded-3xl px-5 py-8 border border-journal-line bg-journal-card text-center shadow-journal-card">
                    <p className="text-base font-bold font-editorial text-journal-ink">
                      {t("noJourneysYet")}
                    </p>
                  </div>
                )}

                <div className="mt-2 gap-3 flex flex-col">
                  {journeys.map((item) => {
                    const span = journeyDateRange(item, locale)
                    return (
                      <article
                        key={item.id}
                        className="journal-card group cursor-pointer"
                        onPointerEnter={(event) => {
                          if (event.pointerType === "mouse")
                            setHoveredJourneyId(item.id)
                        }}
                        onPointerLeave={() =>
                          setHoveredJourneyId((current) =>
                            current === item.id ? null : current
                          )
                        }
                        onFocus={() => setHoveredJourneyId(item.id)}
                        onBlur={(event) => {
                          if (
                            !event.currentTarget.contains(
                              event.relatedTarget as Node | null
                            )
                          ) {
                            setHoveredJourneyId((current) =>
                              current === item.id ? null : current
                            )
                          }
                        }}
                        onClick={() =>
                          onOpen(item.id, destination || undefined)
                        }
                      >
                        {item.coverUrl && (
                          <div className="journal-card-cover aspect-[16/9]">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={item.coverUrl}
                              alt=""
                              loading="lazy"
                              decoding="async"
                            />
                          </div>
                        )}
                        <div className="journal-card-content">
                          <div className="gap-2 flex items-start justify-between">
                            <h2 className="journal-event-title min-w-0 flex-1">
                              <button
                                type="button"
                                onClick={(event) => {
                                  event.stopPropagation()
                                  onOpen(item.id, destination || undefined)
                                }}
                              >
                                {item.title}
                              </button>
                            </h2>
                            {item.role === "OWNER" && (
                              <Button
                                variant="ghost"
                                shape="square"
                                aria-label={t("rename", item.title)}
                                title={t("renameAction")}
                                className="size-7! shrink-0 text-journal-muted! opacity-70 group-hover:opacity-100"
                                onClick={(event) => {
                                  event.stopPropagation()
                                  setFormError(null)
                                  setForm({
                                    id: item.id,
                                    title: item.title,
                                    initial: item.title,
                                  })
                                }}
                              >
                                <Pencil size={14} />
                              </Button>
                            )}
                          </div>
                          <div className="mt-2 gap-x-3 gap-y-1 text-xs flex flex-wrap items-center text-journal-muted tabular-nums">
                            {panel &&
                              (item.visibility === "PUBLIC" ? (
                                <button
                                  type="button"
                                  aria-label={t("viewReactions", item.title)}
                                  className="text-bluegray"
                                  onClick={(event) => {
                                    event.stopPropagation()
                                    panel.open({
                                      id: item.id,
                                      route: mapPhotos
                                        .filter((p) => p.journeyId === item.id)
                                        .map((p) => p.coordinate),
                                    })
                                  }}
                                >
                                  <Globe size={14} />
                                </button>
                              ) : (
                                <Lock
                                  size={13}
                                  aria-label={t("privateOnMap")}
                                />
                              ))}
                            {span && <span>{span}</span>}
                            <span>{t("entries", item.eventCount)}</span>
                            {item.photoCount > 0 && (
                              <span>{t("photoCount", item.photoCount)}</span>
                            )}
                            {item.role === "MEMBER" && (
                              <span className="px-2 py-0.5 rounded-full bg-journal-chip text-journal-ink">
                                {t("shared")}
                              </span>
                            )}
                          </div>
                        </div>
                      </article>
                    )
                  })}
                </div>
              </div>
            )}
          </>
        )}
      </ResizableMapPanel>

      {developerMode && <span className="sr-only">{t("sharedTestData")}</span>}
      {viewer && (
        <PhotoViewer
          photos={viewerPhotos}
          onClose={() => setViewer(null)}
          onOpenEvent={(photo) => {
            const source = byId.get(photo.id)
            if (source) onOpen(source.journeyId, { eventId: source.eventId })
          }}
        />
      )}
      {confirmation}
    </main>
  )
}
