"use client"
import dynamic from "next/dynamic"
import {
  ArrowLeft,
  Bookmark,
  Heart,
  MessageCircle,
  SendHorizontal,
} from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { useI18n } from "@/lib/i18n/react"
import type { EncounterPanel } from "../../contracts"
import type { MapPreview } from "@/modules/domain/encounters"
import { UserSource } from "@periplus/ui/components"

const PhotoViewer = dynamic(() => import("../photos/PhotoViewer"), {
  ssr: false,
})

export function dateRange({ dateRange: range }: MapPreview) {
  if (!range) return ""
  const { start, end } = range
  return (
    start === end
      ? start
      : start +
        " – " +
        (end.slice(0, 4) === start.slice(0, 4) ? end.slice(5) : end)
  ).replaceAll("-", ".")
}

function relativeTime(date: string, locale: string) {
  const seconds = (Date.now() - Date.parse(date)) / 1000
  const unit = seconds >= 86400 ? "day" : seconds >= 3600 ? "hour" : "minute"
  const value = Math.floor(
    seconds / { day: 86400, hour: 3600, minute: 60 }[unit]
  )
  return new Intl.RelativeTimeFormat(locale, { numeric: "auto" }).format(
    -value,
    unit
  )
}

export default function EncounterReader({ panel }: { panel: EncounterPanel }) {
  const { t, locale } = useI18n()
  const { detail, close, failed, busy, userId } = panel
  const [viewer, setViewer] = useState<number | null>(null)
  const [removing, setRemoving] = useState<string | null>(null)
  const [draft, setDraft] = useState("")
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (viewer !== null) return
    function back(event: KeyboardEvent) {
      if (event.key === "Escape" && !event.isComposing) {
        event.preventDefault()
        event.stopPropagation()
        close()
      }
    }
    window.addEventListener("keydown", back, true)
    return () => window.removeEventListener("keydown", back, true)
  }, [close, viewer])
  const photos =
    detail?.events.flatMap((event) =>
      event.photos.map((photo) => ({
        ...photo,
        id: event.id + ":" + photo.assetId,
      }))
    ) ?? []
  return (
    <section
      className="journal-subpage encounter-reader"
      aria-label={detail?.title}
    >
      <header className="journal-subpage-header">
        <button
          type="button"
          autoFocus
          aria-label={t("back")}
          className="size-9 rounded-md grid shrink-0 place-items-center hover:bg-journal-chip"
          onClick={close}
        >
          <ArrowLeft size={18} />
        </button>
        {detail && (
          <>
            <UserSource user={detail.author} className="font-semibold flex-1" />
            <span className="text-xs text-journal-muted tabular-nums">
              {dateRange(detail)}
            </span>
          </>
        )}
      </header>
      {!detail ? (
        <div role="status" className="p-5 text-journal-muted">
          {failed ? t("encounterError") : t("loading")}
        </div>
      ) : (
        <>
          <div className="journal-subpage-body">
            <h1 className="wrap-anywhere">{detail.title}</h1>
            {detail.description && (
              <p className="mt-2 wrap-anywhere whitespace-pre-wrap text-journal-muted">
                {detail.description}
              </p>
            )}
            <ol className="mt-5 ml-3 border-l border-bluegray/30">
              {detail.events.map((event, i) => (
                <li key={event.id} className="pb-6 pl-6 relative">
                  <button
                    type="button"
                    className="block w-full text-left enabled:hover:text-bluegray"
                    disabled={!event.point}
                    onClick={() => panel.locate(event.point!)}
                  >
                    <span className="encounter-number top-0 -left-3 absolute">
                      {i + 1}
                    </span>
                    <b className="text-base block font-editorial wrap-anywhere">
                      {event.title || event.place}
                    </b>
                    <span className="text-xs block text-journal-muted tabular-nums">
                      {event.date} {event.time}{" "}
                      {event.title !== event.place && event.place}
                    </span>
                  </button>
                  {event.body && (
                    <p className="mt-2 leading-6 wrap-anywhere whitespace-pre-wrap">
                      {event.body}
                    </p>
                  )}
                  {event.photos.map((photo) => (
                    <button
                      type="button"
                      key={photo.assetId}
                      className="mt-3 rounded-lg block w-full overflow-hidden"
                      aria-label={t("photoViewer")}
                      onClick={() =>
                        setViewer(
                          photos.findIndex(
                            (p) => p.id === event.id + ":" + photo.assetId
                          )
                        )
                      }
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={photo.url}
                        loading="lazy"
                        className="aspect-[16/9] w-full object-cover"
                        alt={photo.caption}
                      />
                    </button>
                  ))}
                </li>
              ))}
            </ol>
            <section className="pt-4 border-t border-journal-canvas-line">
              <h2>
                {t("journeyComments")}{" "}
                <small className="text-journal-muted">
                  {detail.commentCount}
                </small>
              </h2>
              {detail.comments.map((note) => (
                <article key={note.id} className="mt-4">
                  <div className="gap-2 text-xs flex items-center text-journal-muted">
                    <UserSource user={note.author} />
                    <time className="shrink-0" dateTime={note.createdAt}>
                      {relativeTime(note.createdAt, locale)}
                    </time>
                    {note.author.id === userId && (
                      <div className="gap-2 ml-auto flex shrink-0">
                        {removing === note.id ? (
                          <>
                            <button
                              disabled={busy}
                              className="text-coral"
                              onClick={() => panel.remove(note.id)}
                            >
                              {t("confirmDelete")}
                            </button>
                            <button onClick={() => setRemoving(null)}>
                              {t("cancel")}
                            </button>
                          </>
                        ) : (
                          <button onClick={() => setRemoving(note.id)}>
                            {t("delete")}
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                  <p className="mt-1 ml-7 wrap-anywhere whitespace-pre-wrap">
                    {note.body}
                  </p>
                </article>
              ))}
              <form
                className="mt-5 gap-2 flex"
                onSubmit={async (e) => {
                  e.preventDefault()
                  if (
                    !busy &&
                    draft.trim() &&
                    (await panel.comment(draft.trim()))
                  )
                    setDraft("")
                }}
              >
                <input
                  ref={input}
                  className="min-w-0 rounded-md px-3 text-base flex-1 border border-journal-canvas-line bg-white focus:border-bluegray"
                  maxLength={500}
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  readOnly={busy}
                  placeholder={t("notePrompt")}
                  aria-label={t("notePrompt")}
                />
                <button
                  type="submit"
                  className="size-10 rounded-md grid place-items-center bg-bluegray text-white disabled:opacity-50"
                  aria-label={t("sendNote")}
                  disabled={busy || !draft.trim()}
                >
                  <SendHorizontal size={17} />
                </button>
              </form>
            </section>
          </div>
          {failed && (
            <span className="text-center text-coral" role="alert">
              {t("requestFailed")}
            </span>
          )}
          <footer className="encounter-actions">
            <button
              aria-label={t("journeyLikes")}
              aria-pressed={detail.viewerLiked}
              disabled={busy}
              className="aria-pressed:text-map-marker"
              onClick={panel.like}
            >
              <Heart fill={detail.viewerLiked ? "currentColor" : "none"} />
              {detail.likeCount}
            </button>
            <button
              aria-label={t("journeyComments")}
              onClick={() => {
                input.current?.focus({ preventScroll: true })
                input.current?.scrollIntoView({
                  block: "center",
                  behavior: "smooth",
                })
              }}
            >
              <MessageCircle />
              {detail.commentCount}
            </button>
            <button
              aria-label={t("saveBookmark")}
              aria-pressed={detail.viewerBookmarked}
              disabled={busy || detail.author.id === userId}
              className="aria-pressed:text-olive"
              onClick={panel.bookmark}
            >
              <Bookmark
                fill={detail.viewerBookmarked ? "currentColor" : "none"}
              />
              {detail.bookmarkCount}
            </button>
          </footer>
          {viewer !== null && (
            <PhotoViewer
              photos={photos}
              initialIndex={viewer}
              onClose={() => setViewer(null)}
            />
          )}
        </>
      )}
    </section>
  )
}
