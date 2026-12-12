import { pageLocale } from "@/lib/i18n/server"
import { translations } from "@/lib/i18n/translate"
import type { Metadata, Viewport } from "next"
import localFont from "next/font/local"
import "./globals.css"

const inter = localFont({
  src: "./fonts/inter.woff2",
  weight: "100 900",
  variable: "--font-inter",
  display: "swap",
})
const uiChinese = localFont({
  src: "./fonts/periplus-ui-sc.woff2",
  weight: "100 900",
  variable: "--font-ui-chinese",
  display: "swap",
  preload: false,
  adjustFontFallback: false,
})
const noto = localFont({
  src: "./fonts/noto-sans-sc.woff2",
  weight: "100 900",
  variable: "--font-noto",
  display: "swap",
  preload: false,
  adjustFontFallback: false,
})

export async function generateMetadata(): Promise<Metadata> {
  const { t } = translations[await pageLocale()]
  return { title: t("myJourneys"), description: t("descriptionMeta") }
}

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
}

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html
      lang={await pageLocale()}
      className={`${inter.variable} ${uiChinese.variable} ${noto.variable}`}
    >
      <body className="font-sans antialiased">{children}</body>
    </html>
  )
}
