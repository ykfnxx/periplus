"use client"
import { useI18n } from "@/lib/i18n/react"

import { ArrowRight, MapPin, Route, TrainFront, Plane } from "lucide-react"
import type {
  PlaceChoiceOption,
  RouteBundleOption,
  TransitOption,
  PlanningOptionGroup,
} from "../planning-contracts"

export default function PlanningOptionCard({
  option,
}: {
  option: RouteBundleOption | PlaceChoiceOption | TransitOption
}) {
  const { t } = useI18n()

  if ("line" in option) {
    const Icon = option.transportMode === "FLIGHT" ? Plane : TrainFront
    return (
      <>
        <span className="journal-transit-badge">
          <Icon size={13} />
          {option.line}
        </span>
        <span className="journal-transit-route">
          <span className="journal-transit-endpoint">
            <b>{option.departureTime}</b>
            <span className="journal-transit-place">{option.fromStation}</span>
          </span>
          <span className="journal-transit-axis">
            <ArrowRight size={20} />
            {option.durationText}
          </span>
          <span className="journal-transit-endpoint">
            <b>{option.arrivalTime}</b>
            <span className="journal-transit-place">{option.toStation}</span>
          </span>
        </span>
        {option.tag && <small>{option.tag}</small>}
      </>
    )
  }
  if ("stops" in option)
    return (
      <>
        <span className="planning-card-title">
          <Route size={15} />
          {option.title}
        </span>
        <span className="planning-stops">
          {option.stops.map((stop, i) => (
            <span key={i}>{stop}</span>
          ))}
        </span>
        <small>
          {[
            t("stopCount", option.stopCount ?? option.stops.length),
            option.durationText,
            option.walkingText,
            option.tag,
          ]
            .filter(Boolean)
            .join(" · ")}
        </small>
      </>
    )
  return (
    <>
      <span className="planning-card-title">
        <MapPin size={16} />
        {option.title}
      </span>
      <small>
        {[option.distanceText, option.durationText, option.tag]
          .filter(Boolean)
          .join(" · ")}
      </small>
    </>
  )
}

export function ConstraintChips({
  group,
  ids,
  disabled,
  onEdit,
  onSubmit,
}: {
  group: Extract<PlanningOptionGroup, { kind: "constraint_chips" }>
  ids: string[]
  disabled: boolean
  onEdit: (ids: string[]) => void
  onSubmit: (ids: string[], prompt: string) => void
}) {
  const { t, locale } = useI18n()

  const sections = group.groups.map((section) => ({
    ...section,
    chips: section.chips.map((chip) => ({
      ...chip,
      key: JSON.stringify([section.id, chip.id]),
    })),
  }))
  return (
    <div className="space-y-3">
      {sections.map((section) => (
        <fieldset key={section.id} disabled={disabled}>
          <legend className="mb-1 text-xs text-journal-muted">
            {section.label}
          </legend>
          <div className="planning-chips">
            {section.chips.map((chip) => (
              <button
                type="button"
                key={chip.key}
                aria-pressed={ids.includes(chip.key)}
                onClick={() => {
                  const other = section.multiSelect
                    ? ids
                    : ids.filter(
                        (id) => !section.chips.some((item) => item.key === id)
                      )
                  onEdit(
                    ids.includes(chip.key)
                      ? ids.filter((id) => id !== chip.key)
                      : [...other, chip.key]
                  )
                }}
              >
                {chip.label}
              </button>
            ))}
          </div>
        </fieldset>
      ))}
      <button
        type="button"
        className="planning-apply"
        disabled={
          disabled ||
          !sections.every((s) => s.chips.some((c) => ids.includes(c.key)))
        }
        onClick={() =>
          onSubmit(
            ids,
            sections
              .flatMap((s) =>
                s.chips
                  .filter((c) => ids.includes(c.key))
                  .map((c) => c.value ?? c.label)
              )
              .join(locale === "en" ? ", " : "、")
          )
        }
      >
        {group.submitLabel ?? t("planTrip")}
      </button>
    </div>
  )
}
