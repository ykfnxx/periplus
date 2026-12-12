import { headers } from "next/headers"
import { type Locale, localePath } from "./locale"

export async function pageLocale(): Promise<Locale> {
  return (await headers()).get("x-periplus-locale") === "en" ? "en" : "zh-CN"
}

export async function pagePath(path: string) {
  return localePath(await pageLocale(), path)
}
