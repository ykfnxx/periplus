"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import { motion } from "motion/react"
import { usePrefersReducedMotion } from "@/lib/ui/use-reduced-motion"
import { INK_EASE, INK_SEGMENT_DURATION_SEC } from "@periplus/ui/components"

import { useI18n } from "@/lib/i18n/react"
import type { Locale } from "@/lib/i18n/locale"
const segmenters =
  typeof Intl !== "undefined" && "Segmenter" in Intl
    ? {
        "zh-CN": new Intl.Segmenter("zh-CN", { granularity: "word" }),
        en: new Intl.Segmenter("en", { granularity: "word" }),
      }
    : null

export function segmentInkText(
  text: string,
  locale: Locale = "zh-CN"
): string[] {
  const segmenter = segmenters?.[locale]
  if (!text) return []
  if (!segmenter) return Array.from(text)
  const segments: string[] = []
  for (const part of segmenter.segment(text)) {
    if (part.segment) segments.push(part.segment)
  }
  return segments
}

/**
 * Renders AI reply copy with word-level ink-settle transitions while streaming
 * and collapses to plain text once streaming finishes so no wrapper spans remain.
 */
export default function InkSettleText({
  text,
  streaming = false,
  className,
}: {
  text: string
  streaming?: boolean
  className?: string
}) {
  const { locale } = useI18n()
  const reducedMotion = usePrefersReducedMotion()
  const [bufferedText, setBufferedText] = useState(text)
  const frameRef = useRef<number | null>(null)
  const latestTextRef = useRef(text)

  useEffect(() => {
    latestTextRef.current = text
    if (!streaming || reducedMotion) {
      if (frameRef.current !== null) {
        cancelAnimationFrame(frameRef.current)
        frameRef.current = null
      }
      return
    }
    if (frameRef.current !== null) return
    frameRef.current = requestAnimationFrame(() => {
      frameRef.current = null
      setBufferedText(latestTextRef.current)
    })
  }, [text, streaming, reducedMotion])

  useEffect(
    () => () => {
      if (frameRef.current !== null) cancelAnimationFrame(frameRef.current)
    },
    []
  )

  const activeText =
    streaming && !reducedMotion
      ? text.startsWith(bufferedText) && bufferedText.length > 0
        ? bufferedText
        : text
      : text

  const segments = useMemo(
    () =>
      streaming && !reducedMotion ? segmentInkText(activeText, locale) : [],
    [streaming, reducedMotion, activeText, locale]
  )

  if (!streaming || reducedMotion) {
    return (
      <p className={className} data-ink-streaming={streaming || undefined}>
        {text}
        {streaming && (
          <span
            aria-hidden="true"
            className="ml-0.5 inline-block h-3.5 w-0.5 rounded-full bg-journal-amber align-[-2px] opacity-85"
          />
        )}
      </p>
    )
  }

  return (
    <p className={className} data-ink-streaming="true">
      {segments.map((segment, index) => (
        <motion.span
          key={index}
          initial={{ opacity: 0, filter: "blur(4px)" }}
          animate={{ opacity: 1, filter: "blur(0px)" }}
          transition={{ duration: INK_SEGMENT_DURATION_SEC, ease: INK_EASE }}
          className="inline"
        >
          {segment}
        </motion.span>
      ))}
      <span
        aria-hidden="true"
        className="ml-0.5 inline-block h-3.5 w-0.5 rounded-full bg-journal-amber align-[-2px] opacity-85"
      />
    </p>
  )
}
