"use client"
import { useI18n } from "@/lib/i18n/react"

import { Popover } from "@base-ui/react/popover"
import {
  Camera,
  MoreHorizontal,
  NotebookPen,
  Users,
  Share2,
} from "lucide-react"
import { useState } from "react"
import { Button } from "@/components/kumo/components/button/button"

export default function RecordingMenu({
  onReceipt,
  onMembers,
  onSettings,
  onShare,
  shareDisabled,
}: {
  onReceipt: () => void
  onMembers: () => void
  onShare?: () => void
  shareDisabled?: boolean
  onSettings?: () => void
}) {
  const { t } = useI18n()

  const [open, setOpen] = useState(false)
  const items = [
    {
      label: t("scanReceipt"),
      icon: Camera,
      action: onReceipt,
      disabled: false,
    },
    {
      label: t("collaborators"),
      icon: Users,
      action: onMembers,
      disabled: false,
    },
    ...(onShare
      ? [
          {
            label: t("shareJourney"),
            icon: Share2,
            action: onShare,
            disabled: shareDisabled,
          },
        ]
      : []),
    ...(onSettings
      ? [
          {
            label: t("journeyDetails"),
            icon: NotebookPen,
            action: onSettings,
            disabled: false,
          },
        ]
      : []),
  ]
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger
        render={
          <Button
            variant="ghost"
            shape="square"
            aria-label={t("journeyActions")}
          />
        }
      >
        <MoreHorizontal size={18} />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner
          side="bottom"
          align="end"
          sideOffset={8}
          collisionPadding={12}
          className="z-30"
        >
          <Popover.Popup className="journal-directory w-44 gap-1 rounded-2xl p-2 flex flex-col bg-white shadow-journal outline-none">
            {items.map(({ label, icon: Icon, action, disabled }) => (
              <Button
                key={label}
                variant="ghost"
                disabled={disabled}
                className="gap-3! justify-start!"
                onClick={() => {
                  setOpen(false)
                  action()
                }}
              >
                <Icon size={17} />
                {label}
              </Button>
            ))}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  )
}
