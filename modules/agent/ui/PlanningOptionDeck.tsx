"use client"
import { useI18n } from "@/lib/i18n/react"

import { useLayoutEffect, useRef, useState } from "react"
import { ChevronLeft, ChevronRight } from "lucide-react"
import { motion } from "motion/react"
import { usePrefersReducedMotion } from "@/lib/ui/use-reduced-motion"
import type {
  PlanningMapPreview,
  PlanningOptionGroup,
} from "../planning-contracts"
import { cardLayoutTransition, cardEntranceTransition } from "./motion"
import PlanningOptionCard, { ConstraintChips } from "./PlanningOptionCards"

export interface OptionSelection {
  optionId: string
  optionIds: string[]
  appliedRevision: number | null
  canReplace: boolean
}

export default function PlanningOptionDeck({
  group,
  selected,
  choices,
  disabled,
  onEdit,
  onAdopt,
  onPreview,
}: {
  group: PlanningOptionGroup
  selected?: OptionSelection
  choices?: string[]
  disabled: boolean
  onEdit: (ids: string[]) => void
  onAdopt: (ids: string[], prompt?: string) => void
  onPreview: (preview: PlanningMapPreview | null) => void
}) {
  const { t } = useI18n()

  const scroller = useRef<HTMLDivElement>(null)
  const drag = useRef<{ x: number; scroll: number } | null>(null)
  const dragged = useRef(false)
  const [index, setIndex] = useState(0)
  const indexRef = useRef(0)
  const lastScrollLeft = useRef(0)
  const reduced = usePrefersReducedMotion()
  const head = selected?.optionId
  const previousHead = useRef(head)
  const suppressHover = useRef(false)
  useLayoutEffect(() => {
    if (head === previousHead.current) return
    previousHead.current = head
    if (head && scroller.current) {
      suppressHover.current = true
      const timer = setTimeout(() => {
        suppressHover.current = false
      }, 380)
      scroller.current.scrollLeft = 0
      scroller.current
        .querySelector<HTMLElement>("[data-option]")
        ?.focus({ preventScroll: true })
      return () => clearTimeout(timer)
    }
  }, [head])
  const chosen = choices ?? selected?.optionIds ?? []
  if (group.kind === "constraint_chips")
    return (
      <ConstraintChips
        group={group}
        disabled={disabled}
        ids={chosen}
        onEdit={onEdit}
        onSubmit={onAdopt}
      />
    )
  const options = [...group.options].sort(
    (a, b) => Number(b.id === head) - Number(a.id === head)
  )
  const multi = group.kind === "place_choice" && group.multiSelect

  function previewCard(option: (typeof options)[number]) {
    onPreview(
      selected?.appliedRevision != null &&
        selected.optionIds.includes(option.id)
        ? null
        : (option.preview ?? null)
    )
  }
  function scrollToCard(i: number) {
    const deck = scroller.current!
    const card = deck.children[i] as HTMLElement
    deck.scrollTo({
      left:
        card.offsetLeft - (deck.firstElementChild as HTMLElement).offsetLeft,
      behavior: reduced ? "instant" : "smooth",
    })
    previewCard(options[i])
  }
  return (
    <div className="planning-deck">
      <div
        ref={scroller}
        className="planning-deck-track"
        aria-label={t("options")}
        onMouseLeave={() => {
          if (!drag.current) onPreview(null)
        }}
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget)) onPreview(null)
        }}
        onScroll={(e) => {
          const deck = e.currentTarget
          if (Math.abs(deck.scrollLeft - lastScrollLeft.current) < 1) return
          lastScrollLeft.current = deck.scrollLeft
          const origin = (deck.children[0] as HTMLElement).offsetLeft
          const nearest = options.reduce(
            (best, _, i) =>
              Math.abs(
                (deck.children[i] as HTMLElement).offsetLeft -
                  origin -
                  deck.scrollLeft
              ) <
              Math.abs(
                (deck.children[best] as HTMLElement).offsetLeft -
                  origin -
                  deck.scrollLeft
              )
                ? i
                : best,
            0
          )
          if (nearest === indexRef.current) return
          indexRef.current = nearest
          setIndex(nearest)
          if (!suppressHover.current) previewCard(options[nearest])
        }}
        onPointerDown={(e) => {
          dragged.current = false
          if (e.pointerType === "mouse" && e.button === 0)
            drag.current = { x: e.clientX, scroll: e.currentTarget.scrollLeft }
        }}
        onPointerMove={(e) => {
          const start = drag.current
          if (
            !start ||
            e.buttons !== 1 ||
            (Math.abs(e.clientX - start.x) < 5 && !dragged.current)
          )
            return
          dragged.current = true
          e.currentTarget.setPointerCapture(e.pointerId)
          e.currentTarget.dataset.dragging = "true"
          e.currentTarget.scrollLeft = start.scroll + start.x - e.clientX
        }}
        onPointerUp={(e) => {
          drag.current = null
          delete e.currentTarget.dataset.dragging
        }}
        onPointerCancel={(e) => {
          drag.current = null
          delete e.currentTarget.dataset.dragging
        }}
        onClickCapture={(e) => {
          if (dragged.current) {
            e.stopPropagation()
            dragged.current = false
          }
        }}
      >
        {options.map((option, i) => {
          const picked = (
            multi ? chosen : (selected?.optionIds ?? [])
          ).includes(option.id)
          return (
            <motion.div
              className="planning-deck-slot"
              key={option.id}
              layout={reduced ? false : "position"}
              initial={reduced ? false : { opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              transition={
                reduced
                  ? { duration: 0 }
                  : {
                      ...cardEntranceTransition(i),
                      layout: cardLayoutTransition,
                    }
              }
            >
              <button
                type="button"
                data-option={option.id}
                aria-pressed={picked}
                aria-disabled={disabled}
                className={`journal-card planning-option ${group.kind === "transit_option" ? "journal-card-transit" : group.kind === "place_choice" ? "journal-card-horizontal" : ""}`}
                onMouseEnter={() => {
                  if (suppressHover.current) return
                  previewCard(option)
                }}
                onFocus={() => previewCard(option)}
                onClick={() => {
                  if (disabled) return
                  if (multi)
                    onEdit(
                      picked
                        ? chosen.filter((id) => id !== option.id)
                        : [option.id, ...chosen]
                    )
                  else onAdopt([option.id])
                }}
              >
                <PlanningOptionCard option={option} />
              </button>
            </motion.div>
          )
        })}
      </div>
      <div className="planning-deck-nav">
        {options.length > 1 && (
          <>
            <button
              type="button"
              aria-label={t("previousOption")}
              disabled={index <= 0}
              onClick={() => scrollToCard(index - 1)}
            >
              <ChevronLeft size={14} />
            </button>
            {options.map((option, i) => (
              <button
                type="button"
                key={option.id}
                aria-label={t("viewOption", i + 1)}
                aria-current={index === i}
                onClick={() => scrollToCard(i)}
              >
                <i />
              </button>
            ))}
            <button
              type="button"
              aria-label={t("nextOption")}
              disabled={index >= options.length - 1}
              onClick={() => scrollToCard(index + 1)}
            >
              <ChevronRight size={14} />
            </button>
          </>
        )}
        {multi && (
          <button
            className="planning-apply"
            type="button"
            disabled={disabled || !chosen.length}
            onClick={() => onAdopt(chosen)}
          >
            {t("applyStops", chosen.length)}
          </button>
        )}
      </div>
    </div>
  )
}
