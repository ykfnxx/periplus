import { localeCookie, preferredLocale } from "./locale"

export function requestLocale(request: Request) {
  const explicit = request.headers.get("x-periplus-locale")
  if (explicit === "en" || explicit === "zh-CN") return explicit
  const cookie = request.headers
    .get("cookie")
    ?.split(";")
    .map((value) => value.trim())
    .find((value) => value.startsWith(localeCookie + "="))
  return preferredLocale(
    cookie?.slice(localeCookie.length + 1),
    request.headers.get("accept-language")
  )
}
