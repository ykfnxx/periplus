import { useI18n } from "@/lib/i18n/react"
import type { EncounterPanel } from "../../contracts"
import { UserSource } from "@periplus/ui/components"
import { dateRange } from "./EncounterReader"

export default function SavedJourneys({ panel }: { panel: EncounterPanel }) {
  const { t } = useI18n()
  return (
    <div className="journal-list min-h-0 flex-1 overflow-y-auto overscroll-contain">
      {panel.bookmarksFailed ? (
        <p role="alert" className="py-5 text-coral">
          {t("encounterError")}
        </p>
      ) : (
        !panel.bookmarks.length && (
          <p className="px-4 py-8 text-sm text-center text-journal-muted">
            {t("noBookmarks")}
          </p>
        )
      )}
      {panel.bookmarks.map((story) => (
        <button
          key={story.id}
          className="gap-3 py-4 flex w-full items-center border-b border-journal-canvas-line text-left hover:text-bluegray"
          onClick={() => panel.open(story)}
        >
          {story.coverUrl && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              className="size-16 rounded-md object-cover"
              src={story.coverUrl}
              alt=""
            />
          )}
          <span className="min-w-0 flex-1">
            <b className="mb-2 text-base block truncate font-editorial">
              {story.title}
            </b>
            <span className="gap-2 text-xs flex items-center justify-between text-journal-muted">
              <UserSource user={story.author} />
              <span className="shrink-0 tabular-nums">{dateRange(story)}</span>
            </span>
          </span>
        </button>
      ))}
    </div>
  )
}
