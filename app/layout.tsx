import type { Metadata, Viewport } from "next"
import localFont from "next/font/local"
import { ThemeProvider } from "next-themes"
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

export const metadata: Metadata = {
  title: "我的旅程",
  description: "用文字和照片，记下走过的旅程",
}

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html
      lang="zh-CN"
      className={`${inter.variable} ${uiChinese.variable} ${noto.variable}`}
      suppressHydrationWarning
    >
      <body className="font-sans antialiased">
        <ThemeProvider
          attribute="class"
          defaultTheme="system"
          enableSystem
          disableTransitionOnChange
        >
          {children}
        </ThemeProvider>
      </body>
    </html>
  )
}
