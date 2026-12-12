"use client"
import { useRouter } from "next/navigation"
import { localeCookie, localePath } from "./locale"
import { useI18n } from "./react"

export default function LanguageSwitch({ menu = false }: { menu?: boolean }) {
  const { locale, t } = useI18n()
  const router = useRouter()
  const next = locale === "en" ? "zh-CN" : "en"
  function change() {
    const { pathname, search, hash } = window.location
    document.cookie = `${localeCookie}=${next}; Path=/; Max-Age=31536000; SameSite=Lax`
    router.replace(
      localePath(next, pathname.replace(/^\/(zh|en)(?=\/|$)/, "") || "/") +
        search +
        hash,
      { scroll: false }
    )
  }
  return (
    <button
      type="button"
      onClick={change}
      className={
        menu
          ? "flex min-h-11 w-full items-center justify-between gap-3 rounded-lg px-3 text-sm font-medium hover:bg-journal-chip"
          : "btn-link"
      }
      aria-label={t("switchLanguage")}
    >
      {menu && <span>{t("language")}</span>}
      {menu ? (
        <span>
          <span
            lang="zh-CN"
            className={
              locale === "zh-CN" ? "font-semibold" : "text-journal-muted"
            }
          >
            中文
          </span>{" "}
          /{" "}
          <span
            lang="en"
            className={locale === "en" ? "font-semibold" : "text-journal-muted"}
          >
            EN
          </span>
        </span>
      ) : (
        <span lang={next}>{next === "en" ? "EN" : "中文"}</span>
      )}
    </button>
  )
}
