"use client"

import { Dialog } from "@base-ui/react/dialog"
import { useCallback, useState, type ReactNode } from "react"

export default function MomentPanelSheet({
  label,
  onCancel,
  children,
}: {
  label: string
  onCancel: () => void
  children: ReactNode
}) {
  const [host, setHost] = useState<HTMLElement | null>(null)
  const locatePanel = useCallback((anchor: HTMLSpanElement | null) => {
    if (anchor)
      setHost(
        anchor.closest<HTMLElement>(".journal-subpage.journal-composer") ??
          anchor.parentElement
      )
  }, [])

  return (
    <>
      <span hidden ref={locatePanel} />
      {host && (
        <Dialog.Root
          open
          modal="trap-focus"
          onOpenChange={(open) => {
            if (!open) onCancel()
          }}
        >
          <Dialog.Portal container={host} className="moments-sheet-layer">
            <Dialog.Backdrop className="moments-sheet-backdrop" />
            <Dialog.Popup
              className="moments-sheet-popup"
              aria-label={label}
              onKeyDown={(event) => {
                // The surrounding editor handles Escape too.
                if (event.key === "Escape") {
                  event.stopPropagation()
                }
              }}
            >
              <div className="moments-sheet-handle" aria-hidden="true" />
              {children}
            </Dialog.Popup>
          </Dialog.Portal>
        </Dialog.Root>
      )}
    </>
  )
}
