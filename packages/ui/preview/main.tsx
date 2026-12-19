import { useEffect, useState } from "react"
import { createRoot } from "react-dom/client"
import { LocaleProvider, type Locale } from "@periplus/ui/shared"
import { Button, Modal } from "@periplus/ui/primitives"
import {
  EventCard,
  EventTimeline,
  PlanningOptionDeck,
  type OptionSelection,
} from "@periplus/ui/components"
import {
  previewEvents,
  previewOptionGroup,
  previewWeather,
} from "./fixtures"

function StandalonePreview() {
  const [locale, setLocale] = useState<Locale>("zh-CN")
  const [selectedId, setSelectedId] = useState<string>(previewEvents[0]!.id)
  const [compact, setCompact] = useState(() => window.innerWidth < 768)
  const [selection, setSelection] = useState<OptionSelection | undefined>()
  const [lastAction, setLastAction] = useState("idle")
  const [modalOpen, setModalOpen] = useState(false)

  useEffect(() => {
    const onResize = () => setCompact(window.innerWidth < 768)
    window.addEventListener("resize", onResize)
    return () => window.removeEventListener("resize", onResize)
  }, [])

  const selectedEvent =
    previewEvents.find((item) => item.id === selectedId) ?? previewEvents[0]!

  return (
    <LocaleProvider locale={locale}>
      <main className="ui-preview-shell">
        <header className="ui-preview-bar">
          <strong>Periplus UI</strong>
          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              data-testid="toggle-locale"
              onClick={() =>
                setLocale((current) => (current === "zh-CN" ? "en" : "zh-CN"))
              }
            >
              {locale === "zh-CN" ? "English" : "中文"}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              data-testid="open-modal"
              onClick={() => setModalOpen(true)}
            >
              {locale === "zh-CN" ? "弹窗" : "Dialog"}
            </Button>
          </div>
        </header>

        <section className="ui-preview-stage">
          <div className="ui-preview-dial-box">
            <EventTimeline
              events={previewEvents}
              selectedId={selectedId}
              compact={compact}
              canEdit={false}
              loading={false}
              onSelect={(id) => {
                setSelectedId(id)
                setLastAction(`select:${id}`)
              }}
              onOpen={(event) => setLastAction(`open:${event.id}`)}
              onEdit={(event) => setLastAction(`edit:${event.id}`)}
              onRemove={(event) => setLastAction(`remove:${event.id}`)}
            />
          </div>

          <div className="ui-preview-panel">
            <PlanningOptionDeck
              group={previewOptionGroup}
              selected={selection}
              disabled={false}
              onEdit={() => {}}
              onAdopt={(ids) => {
                const optionId = ids[0]
                if (!optionId) return
                setSelection({
                  optionId,
                  optionIds: ids,
                  appliedRevision: 1,
                  canReplace: true,
                })
                setLastAction(`adopt:${optionId}`)
              }}
              onPreview={() => {}}
            />
          </div>
        </section>

        <output className="ui-preview-status" data-testid="preview-output">
          <span data-testid="output-locale">{locale}</span>
          <span data-testid="output-selected-id">{selectedEvent.id}</span>
          <span data-testid="output-selected-date">{selectedEvent.date}</span>
          <span data-testid="output-adopted-id">
            {selection?.optionId ?? "none"}
          </span>
          <span data-testid="output-last-action">{lastAction}</span>
        </output>

        <section className="ui-preview-cards">
          {previewEvents.map((entry, index) => (
            <EventCard
              key={entry.id}
              entry={entry}
              weather={previewWeather[entry.id] ?? null}
              index={index}
              selected={entry.id === selectedId}
              canEdit={false}
              canRemove={false}
              canMove={false}
              moveDisabled
              onReceipt={(eventId, assetId) =>
                setLastAction(`receipt:${eventId}:${assetId}`)
              }
              onSelect={(eventId) => {
                setSelectedId(eventId)
                setLastAction(`card:${eventId}`)
              }}
              onExpand={(eventId) => setLastAction(`photo:${eventId}`)}
              onEdit={(eventId) => setLastAction(`edit:${eventId}`)}
              onRemove={(event) => setLastAction(`remove:${event.id}`)}
              onRead={(eventId) => setLastAction(`read:${eventId}`)}
              onArrive={(eventId) => setLastAction(`arrive:${eventId}`)}
              onSkip={(eventId) => setLastAction(`skip:${eventId}`)}
            />
          ))}
        </section>

        {modalOpen && (
          <Modal
            title={locale === "zh-CN" ? "组件弹窗" : "Component dialog"}
            onClose={() => setModalOpen(false)}
          >
            {(close) => (
              <div className="flex justify-end">
                <Button variant="primary" onClick={close}>
                  {locale === "zh-CN" ? "确定" : "Done"}
                </Button>
              </div>
            )}
          </Modal>
        )}
      </main>
    </LocaleProvider>
  )
}

createRoot(document.getElementById("root")!).render(<StandalonePreview />)
