"use client"
import { useI18n } from "@/lib/i18n/react"
import LanguageSwitch from "@/lib/i18n/LanguageSwitch"

import { Fragment } from "react"
import { cn } from "@periplus/ui/primitives"
import {
  ArrowRight,
  CalendarDays,
  ChevronUp,
  Clock3,
  ImageIcon,
  MapPin,
  TrainFront,
} from "lucide-react"
import type { SharedJourney } from "@/modules/domain/contracts/sharing"
import { sharedTransit, sharedTime } from "@/modules/domain/shared-formatting"
import { categoryLabels } from "@/modules/domain/formatting"
import { dateLabel } from "@/modules/domain/formatting"
import { EventWeather } from "@periplus/ui/components"
import ShareGallery, {
  SharePhoto,
  type ShareGalleryPhoto,
} from "./ShareGallery"
import "@/styles/tailwind-public.css"
import "./share-document.css"

export default function SharedJourneyDocument({
  document,
  photoUrls,
  preview = false,
}: {
  document: SharedJourney
  photoUrls: Record<string, string>
  preview?: boolean
}) {
  const { t, locale } = useI18n()

  const photos: ShareGalleryPhoto[] = document.events.flatMap((event) =>
    event.photos.map((photo) => ({
      id: `${event.id}:${photo.assetId}`,
      url: photoUrls[photo.assetId],
      caption: photo.caption,
      author: photo.author,
      alt:
        photo.caption ||
        t("eventPhoto", event.title || categoryLabels(locale)[event.category]),
    }))
  )
  const indices = new Map(photos.map((photo, index) => [photo.id, index]))
  const days = new Map<string, string>()
  for (const event of document.events)
    if (!days.has(event.date)) days.set(event.date, event.id)
  const title = document.title.split("·")
  const weather = document.events.some((event) => event.weather)
  function figure(
    eventId: string,
    photo: SharedJourney["events"][number]["photos"][number]
  ) {
    const index = indices.get(`${eventId}:${photo.assetId}`)!
    return (
      <figure key={photo.assetId}>
        <SharePhoto
          photo={photos[index]}
          index={index}
          priority={index === 0}
        />
        {(photo.caption || photo.author) && (
          <figcaption className="share-photo-credit">
            {photo.caption && <span>{photo.caption}</span>}
            <span>
              <ImageIcon size={14} aria-hidden="true" /> {t("photoCredit")}{" "}
              {photo.author}
            </span>
          </figcaption>
        )}
      </figure>
    )
  }
  return (
    <ShareGallery photos={photos}>
      <article
        className={cn("share-doc", preview && "share-preview")}
        aria-label={t("journal", document.title)}
      >
        <header className="share-brand-row">
          <span className="share-brand">Periplus</span>
          <span>
            {document.authors.join(locale === "en" ? ", " : "、")}
            {document.authors.length ? t("journalSuffix") : ""}
          </span>
        </header>
        <div className="share-opening" id="journey-heading">
          <h1>
            {title.length === 2 ? (
              <>
                {title[0].trim()} ·<br />
                {title[1].trim()}
              </>
            ) : (
              document.title
            )}
          </h1>
          <div>
            {document.description && (
              <p className="share-intro">{document.description}</p>
            )}
            <div className="share-byline">
              {document.events[0] && (
                <span>
                  <CalendarDays size={16} aria-hidden="true" />
                  {new Intl.DateTimeFormat(locale, {
                    month: locale === "en" ? "long" : "2-digit",
                    year: "numeric",
                    timeZone: "UTC",
                  }).format(new Date(document.events[0].date + "T00:00:00Z"))}
                </span>
              )}
              {!!document.cities.length && (
                <span>
                  <MapPin size={16} aria-hidden="true" />
                  {document.cities.join(" · ")}
                </span>
              )}
              <span>
                {t("by")} {document.authors.join(locale === "en" ? ", " : "、")}
              </span>
            </div>
          </div>
        </div>
        {!!days.size && (
          <nav className="share-days" aria-label={t("jumpToDate")}>
            <div>
              {[...days].map(([date, first]) => (
                <a key={date} href={`#day-${first}`}>
                  {dateLabel(date, locale)}
                </a>
              ))}
            </div>
            <a href="#journey-heading" aria-label={t("backToTop")}>
              <ChevronUp size={18} />
            </a>
          </nav>
        )}
        <div className="share-story">
          {document.events.map((event, position) => {
            const transport =
              event.transit && sharedTransit(event.transit, locale)
            return (
              <Fragment key={event.id}>
                {document.events[position - 1]?.date !== event.date && (
                  <h2 className="share-day-heading" id={`day-${event.id}`}>
                    {dateLabel(event.date, locale)}
                    <span>
                      {new Intl.DateTimeFormat(locale, {
                        weekday: "long",
                        timeZone: "UTC",
                      }).format(new Date(`${event.date}T00:00:00Z`))}
                    </span>
                  </h2>
                )}
                {transport ? (
                  <article
                    className="share-event share-transit"
                    aria-label={t(
                      "transitRoute",
                      transport.mode,
                      transport.fromName,
                      transport.toName
                    )}
                  >
                    <div className="share-transit-main">
                      <div>
                        <div className="share-clock">{transport.departure}</div>
                        <h3>{transport.fromName}</h3>
                      </div>
                      <div className="share-route">
                        <span>
                          <TrainFront size={16} aria-hidden="true" />
                          {transport.mode}
                        </span>
                        {transport.duration && (
                          <span>{transport.duration}</span>
                        )}
                        {transport.distance && (
                          <span>{transport.distance}</span>
                        )}
                        <div>
                          <ArrowRight size={17} />
                        </div>
                        {transport.line && <span>{transport.line}</span>}
                      </div>
                      <div className="share-transit-end">
                        <div className="share-clock">{transport.arrival}</div>
                        <h3>{transport.toName}</h3>
                      </div>
                    </div>
                    {!!event.photos.length && (
                      <div className="share-transit-photos">
                        {event.photos.map((photo) => figure(event.id, photo))}
                      </div>
                    )}
                    {transport.note && (
                      <p className="share-transit-note">{transport.note}</p>
                    )}
                    {event.body && <p className="share-body">{event.body}</p>}
                    {!!event.costs.length && (
                      <div className="share-cost">
                        <span>{t("expenses")}</span>
                        <strong>{event.costs.join(" · ")}</strong>
                      </div>
                    )}
                    <p className="share-source">
                      {t("by")} {event.author}
                    </p>
                  </article>
                ) : (
                  <article
                    className={cn(
                      "share-event",
                      `share-${event.category.toLowerCase()}`,
                      event.photos.length > 0 && "share-has-photos"
                    )}
                    id={`event-${event.id}`}
                  >
                    {!!event.photos.length && (
                      <div
                        className={cn(
                          "share-event-media",
                          event.photos.length > 1 && "share-multi-photo"
                        )}
                      >
                        {event.photos.map((photo) => figure(event.id, photo))}
                      </div>
                    )}
                    <div className="share-event-reading">
                      <h3>
                        {event.title || categoryLabels(locale)[event.category]}
                      </h3>
                      <div className="share-event-meta">
                        {event.location && (
                          <span>
                            <MapPin size={15} aria-hidden="true" />
                            {event.location}
                          </span>
                        )}
                        {event.timeLabel && (
                          <span>
                            <Clock3 size={15} aria-hidden="true" />
                            {sharedTime(event.timeLabel, locale)}
                          </span>
                        )}
                        <EventWeather weather={event.weather} />
                      </div>
                      {event.body && <p className="share-body">{event.body}</p>}
                      {!!event.costs.length && (
                        <div className="share-cost">
                          <span>{t("expenses")}</span>
                          <strong>{event.costs.join(" · ")}</strong>
                        </div>
                      )}
                      <p className="share-source">
                        {t("by")} {event.author}
                      </p>
                    </div>
                  </article>
                )}
              </Fragment>
            )
          })}
        </div>
        <footer className="share-footer">
          <div>
            {t("by")} {document.authors.join(locale === "en" ? ", " : "、")}
            {weather && (
              <p>
                {t("weatherBy")}
                {locale === "en" && " "}
                <a
                  href="https://open-meteo.com/"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Open-Meteo
                </a>{" "}
                ·{" "}
                <a
                  href="https://open-meteo.com/en/licence"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  CC BY 4.0
                </a>
              </p>
            )}
          </div>
          <div>
            Periplus
            <br />
            {t("momentsOnTheRoad")}
          </div>
          {!preview && <LanguageSwitch />}
        </footer>
      </article>
    </ShareGallery>
  )
}
