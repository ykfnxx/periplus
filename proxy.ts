import { periplusServerConfig } from "@/config/periplus.server"
import { NextResponse, type NextRequest } from "next/server"
import {
  localeCookie,
  localePath,
  pathLocale,
  preferredLocale,
} from "@/lib/i18n/locale"

const page =
  /^\/(?:login|register|drafts|settings\/agents|journeys(?:\/[^/]+)?)?$/
const privateLink = /^\/(?:(?:join|s)\/[^/]+|journeys\/[^/]+\/share)$/

export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl
  const locale = pathLocale(pathname.split("/")[1])
  if (locale) {
    const headers = new Headers(request.headers)
    headers.set("x-periplus-locale", locale)
    return NextResponse.next({ request: { headers } })
  }
  const isPrivate = privateLink.test(pathname)
  if (!isPrivate && !page.test(pathname)) return NextResponse.next()
  const preferred = preferredLocale(
    request.cookies.get(localeCookie)?.value,
    request.headers.get("accept-language")
  )
  // Keep the redirect on the public origin even behind a reverse proxy.
  return NextResponse.redirect(
    new URL(
      localePath(preferred, pathname) + search,
      periplusServerConfig.app.baseUrl
    ),
    {
      status: 307,
      headers: {
        "Cache-Control": "private, no-store",
        ...(isPrivate && {
          "Referrer-Policy": "no-referrer",
          "X-Robots-Tag": "noindex, nofollow",
        }),
      },
    }
  )
}

export const config = {
  matcher: [
    "/",
    "/zh/:path*",
    "/en/:path*",
    "/login",
    "/register",
    "/drafts",
    "/settings/agents",
    "/journeys/:path*",
    "/join/:token",
    "/s/:token",
  ],
}
