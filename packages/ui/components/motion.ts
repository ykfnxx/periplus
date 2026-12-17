export const INK_EASE = [0.16, 1, 0.3, 1] as const

export const INK_SEGMENT_DURATION_SEC = 0.24
export const CARD_STAGGER_SEC = 0.055
export const CARD_REORDER_DURATION_SEC = 0.32
export const PANEL_TRANSITION_DURATION_SEC = 0.26
export const ROUTE_DRAW_DURATION_MS = 550

export const cardLayoutTransition = {
  duration: CARD_REORDER_DURATION_SEC,
  ease: INK_EASE,
} as const

export const cardEntranceTransition = (index: number) => ({
  duration: 0.22,
  delay: index * CARD_STAGGER_SEC,
  ease: INK_EASE,
})
