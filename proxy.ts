import { periplusServerConfig } from "@/config/periplus.server"
import { NextResponse, type NextRequest } from "next/server"
import {
  localeCookie,
  localePath,
  pathLocale,
  preferredLocale,
} from "@/lib/i18n/locale"
import { getDocLinkHeader } from "@/modules/docs/registry"

const page =
  /^\/(?:login|register|drafts|settings\/agents|journeys(?:\/[^/]+)?|docs(?:\/(?!agent(?:\/|$)).*)?)?$/
const privateLink = /^\/(?:(?:join|s)\/[^/]+|journeys\/[^/]+\/share)$/
const agentSpecMd = /^\/docs\/agent\/([^/]+)\.md$/
const localizedDocMd = /^\/(zh|en)\/docs\/(.+)\.md$/
const neutralDocMd = /^\/docs\/(?!agent\/)(.+)\.md$/
const localizedDocPage = /^\/(zh|en)\/docs(?:\/(.*))?$/

export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl

  const agentMatch = agentSpecMd.exec(pathname)
  if (agentMatch) {
    return NextResponse.rewrite(
      new URL(`/api/docs/raw/agent/${agentMatch[1]}`, request.url)
    )
  }
  const localizedMdMatch = localizedDocMd.exec(pathname)
  if (localizedMdMatch) {
    return NextResponse.rewrite(
      new URL(
        `/api/docs/raw/${localizedMdMatch[1]}/${localizedMdMatch[2]}`,
        request.url
      )
    )
  }
  const neutralMdMatch = neutralDocMd.exec(pathname)
  if (neutralMdMatch) {
    return NextResponse.rewrite(
      new URL(`/api/docs/raw/en/${neutralMdMatch[1]}`, request.url)
    )
  }

  const locale = pathLocale(pathname.split("/")[1])
  if (locale) {
    const headers = new Headers(request.headers)
    headers.set("x-periplus-locale", locale)
    const response = NextResponse.next({ request: { headers } })
    const docMatch = localizedDocPage.exec(pathname)
    if (docMatch) {
      const slug = (docMatch[2] ?? "").replace(/\/+$/, "") || "welcome"
      const linkHeader = getDocLinkHeader(locale === "en" ? "en" : "zh", slug)
      if (linkHeader) response.headers.set("Link", linkHeader)
    }
    return response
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
    "/docs",
    "/docs/:path*",
    "/login",
    "/register",
    "/drafts",
    "/settings/agents",
    "/journeys/:path*",
    "/join/:token",
    "/s/:token",
  ],
}
