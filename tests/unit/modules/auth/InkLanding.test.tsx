import { LocaleProvider } from "@/lib/i18n/react"
import { render, screen, within } from "@testing-library/react"
import { expect, it, vi } from "vitest"
import InkLanding from "@/modules/auth/ui/InkLanding"

vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn() }) }))

it("links to standalone auth pages and presents core capabilities directly without example switchers", () => {
  render(<InkLanding />)
  const nav = screen.getByRole("navigation", { name: "主入口" })
  expect(within(nav).getByRole("link", { name: "登录" })).toHaveAttribute(
    "href",
    "/zh/login"
  )
  expect(within(nav).getByRole("link", { name: "受邀注册" })).toHaveAttribute(
    "href",
    "/zh/register"
  )
  expect(
    screen.getByRole("heading", { name: "出发前，对话定下路线" })
  ).toBeVisible()
  expect(
    screen.getByRole("heading", { name: "在路上，照片与轨迹自然成卷" })
  ).toBeVisible()
  expect(
    screen.getByRole("heading", { name: "接入你的外部 Agent" })
  ).toBeVisible()
  expect(
    screen.getByRole("img", { name: "外部 Agent 接入与版本校验写入流程示意" })
  ).toBeVisible()
  expect(
    screen.getByRole("heading", { name: "一键发布长文游记" })
  ).toBeVisible()
  expect(
    screen.getByRole("heading", { name: "山野断网，落笔不停" })
  ).toBeVisible()
  expect(screen.queryByRole("button", { name: "地图工作台" })).toBeNull()
  expect(screen.queryByRole("button", { name: "公开长文分享" })).toBeNull()
  expect(screen.queryByRole("button", { name: "确认入账演示" })).toBeNull()
})

it("renders English landing sections and links under the en locale", () => {
  render(
    <LocaleProvider locale="en">
      <InkLanding />
    </LocaleProvider>
  )
  const nav = screen.getByRole("navigation", { name: "Main navigation" })
  expect(within(nav).getByRole("link", { name: "Sign in" })).toHaveAttribute(
    "href",
    "/en/login"
  )
  expect(within(nav).getByRole("link", { name: "Join" })).toHaveAttribute(
    "href",
    "/en/register"
  )
  expect(
    screen.getByRole("heading", { name: "Plan the route before you go" })
  ).toBeVisible()
  expect(
    screen.getByRole("heading", { name: "Record the road as it unfolds" })
  ).toBeVisible()
  expect(
    screen.getByRole("heading", { name: "Connect your own agent" })
  ).toBeVisible()
})
