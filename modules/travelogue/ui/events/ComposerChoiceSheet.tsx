"use client"
import { useI18n } from "@/lib/i18n/react"

import { Check } from "lucide-react"
import { useId } from "react"
import MomentPanelSheet from "./MomentPanelSheet"

export default function ComposerChoiceSheet({
  title,
  options,
  value,
  onSelect,
  onClose,
}: {
  title: string
  options: { value: string; label: string }[]
  value: string
  onSelect: (value: string) => void
  onClose: () => void
}) {
  const { t } = useI18n()

  const groupId = useId()
  return (
    <MomentPanelSheet label={title} onCancel={onClose}>
      <div className="moments-wheel-header">
        <button
          className="moments-wheel-cancel"
          type="button"
          onClick={onClose}
        >
          {t("cancel")}
        </button>
        <strong>{title}</strong>
        <span />
      </div>
      <div className="moments-choice-list" role="group" aria-label={title}>
        {options.map((option) => (
          <label key={option.value} className="moments-choice-option">
            <input
              type="radio"
              className="sr-only"
              name={groupId}
              checked={option.value === value}
              onChange={() => onSelect(option.value)}
              onClick={() => {
                if (option.value === value) onClose()
              }}
            />
            {option.label}
            {option.value === value && <Check size={16} aria-hidden="true" />}
          </label>
        ))}
      </div>
    </MomentPanelSheet>
  )
}
