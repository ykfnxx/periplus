export type Locale = "zh-CN" | "en"
export const localeCookie = "periplus_locale"

export function pathLocale(segment: string): Locale | undefined {
  if (segment === "zh") return "zh-CN"
  if (segment === "en") return "en"
}

export function localePath(locale: Locale, path: string) {
  return (locale === "en" ? "/en" : "/zh") + (path === "/" ? "" : path)
}

export function preferredLocale(
  cookie?: string,
  accept?: string | null
): Locale {
  if (cookie === "zh-CN" || cookie === "zh") return "zh-CN"
  if (cookie === "en") return "en"
  let best: Locale = "zh-CN"
  let weight = 0
  for (const entry of accept?.split(",") ?? []) {
    const [tag, quality] = entry
      .trim()
      .toLowerCase()
      .split(/\s*;\s*q=/)
    const locale = pathLocale(tag.split("-")[0])
    const q = Number(quality ?? 1)
    if (locale && q > weight && q <= 1) {
      best = locale
      weight = q
    }
  }
  return best
}
