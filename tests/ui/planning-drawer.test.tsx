import { expect, it, vi } from "vitest"
import { render, screen, fireEvent } from "@testing-library/react"
import PlanningDrawer from "@/modules/agent/ui/PlanningDrawer"

it("displays first-use guidance, sends a draft, and offers stop only during a turn", () => {
  const props = {
    activeSteps: [],
    liveOptionGroups: [],
    selectedOptions: {},
    choiceDrafts: {},
    adopting: false,
    revision: 1,
    canUndo: true,
    onEditChoices: vi.fn(),
    onAdopt: vi.fn(),
    onPreview: vi.fn(),
    onUndoSelection: vi.fn(),
    onViewItinerary: vi.fn(),
    messages: [],
    draft: "",
    onDraftChange: vi.fn(),
    phase: "ready" as const,
    partial: "",
    activity: "",
    error: null,
    onUndo: vi.fn(),
    onSend: vi.fn(),
    onStop: vi.fn(),
    onClear: vi.fn(),
    onReload: vi.fn(),
    onClose: vi.fn(),
  }
  const view = render(<PlanningDrawer {...props} />)
  fireEvent.click(screen.getByRole("button", { name: "轻松慢游" }))
  expect(props.onSend).toHaveBeenCalledWith("轻松慢游")
  fireEvent.change(screen.getByRole("textbox", { name: "规划要求" }), {
    target: { value: "京都两天" },
  })
  expect(props.onDraftChange).toHaveBeenCalledWith("京都两天")
  view.rerender(<PlanningDrawer {...props} draft="京都两天" />)
  fireEvent.click(screen.getByRole("button", { name: "发送规划要求" }))
  expect(props.onSend).toHaveBeenCalledWith("京都两天")
  view.rerender(
    <PlanningDrawer
      {...props}
      phase="sending"
      partial="第一天"
      activity="正在查找地点"
    />
  )
  expect(screen.getByRole("status")).toHaveTextContent("正在查找地点")
  fireEvent.click(screen.getByRole("button", { name: "停止规划" }))
  expect(props.onStop).toHaveBeenCalledOnce()
  const textbox = screen.getByRole("textbox")
  textbox.focus()
  fireEvent.keyDown(textbox, { key: "Escape" })
  expect(textbox).not.toHaveFocus()
  fireEvent.click(screen.getByRole("button", { name: "收起规划" }))
  expect(props.onClose).toHaveBeenCalledOnce()
})
