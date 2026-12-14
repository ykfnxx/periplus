import { fireEvent, render, screen } from "@testing-library/react"
import { expect, it, vi } from "vitest"
import { LocaleProvider } from "@/lib/i18n/react"
import {
  findDocPage,
  getPrevNextPages,
  type DocSearchEntry,
} from "@/modules/docs/registry"
import DocsShell from "@/modules/docs/ui/DocsShell"

const push = vi.fn()
const replace = vi.fn()
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace }),
}))

const sampleIndex: DocSearchEntry[] = [
  {
    slug: "welcome",
    pillar: "intro",
    pillarLabel: "入门",
    groupLabel: "快速开始",
    title: "欢迎使用 Periplus",
    description: "了解 Periplus 的定位、核心功能模块以及文档阅读顺序。",
    headings: [{ id: "功能概览", text: "功能概览" }],
    excerpt: "Periplus 是以地图与照片为核心的游记工具",
  },
  {
    slug: "features/planning",
    pillar: "features",
    pillarLabel: "功能",
    groupLabel: "智能规划与账单",
    title: "内置路线规划",
    description: "使用内置路线规划查询地点、路程、列车与航班。",
    headings: [{ id: "备选方案与一键撤销", text: "备选方案与一键撤销" }],
    excerpt: "打开路线规划输入目的地或偏好",
  },
]

it("renders pure human docs reading layout with zero in-page agent switches or copy-for-agent UI", () => {
  const page = findDocPage("features/planning")!
  const { prev, next } = getPrevNextPages(page.slug)

  render(
    <LocaleProvider locale="zh-CN">
      <DocsShell
        docLocale="zh"
        page={page}
        html='<h1 id="内置路线规划">内置路线规划</h1><p>输入目的地与天数。</p><h2 id="备选方案与一键撤销">备选方案与一键撤销</h2>'
        toc={[
          { id: "备选方案与一键撤销", text: "备选方案与一键撤销", level: 2 },
        ]}
        prev={prev}
        next={next}
        searchIndex={sampleIndex}
      />
    </LocaleProvider>
  )

  expect(
    screen.getByRole("heading", { level: 1, name: "内置路线规划" })
  ).toBeVisible()
  expect(screen.getByRole("link", { name: "入门" })).toHaveAttribute(
    "href",
    "/zh/docs/welcome"
  )
  expect(screen.getByRole("link", { name: "功能" })).toHaveAttribute(
    "aria-current",
    "true"
  )
  expect(screen.getByRole("link", { name: "开发者" })).toHaveAttribute(
    "href",
    "/zh/docs/developers/mcp"
  )
  expect(screen.getByRole("link", { name: "打开 Periplus" })).toHaveAttribute(
    "href",
    "/zh/journeys"
  )

  // Verify zero in-page Agent switches, Markdown buttons, or Copy-for-agent UI
  expect(screen.queryByText(/给 Agent 看|For agents/i)).toBeNull()
  expect(screen.queryByText(/查看 Markdown|View as Markdown/i)).toBeNull()
  expect(screen.queryByText(/复制给 Agent|Copy for agent/i)).toBeNull()
})

it("opens search modal via button or Cmd/Ctrl+K and filters results", () => {
  const page = findDocPage("welcome")!
  const { prev, next } = getPrevNextPages(page.slug)

  render(
    <LocaleProvider locale="zh-CN">
      <DocsShell
        docLocale="zh"
        page={page}
        html='<h1 id="欢迎使用">欢迎使用 Periplus</h1>'
        toc={[]}
        prev={prev}
        next={next}
        searchIndex={sampleIndex}
      />
    </LocaleProvider>
  )

  fireEvent.keyDown(window, { key: "k", metaKey: true })
  const input = screen.getByPlaceholderText("搜索文档、功能或接口…")
  expect(input).toBeVisible()

  fireEvent.change(input, { target: { value: "路线规划" } })
  const hit = screen.getByRole("option", { name: /内置路线规划/ })
  expect(hit).toBeVisible()
  expect(hit).toHaveAttribute("href", "/zh/docs/features/planning")

  fireEvent.keyDown(input, { key: "Escape" })
  expect(screen.queryByPlaceholderText("搜索文档、功能或接口…")).toBeNull()
})
