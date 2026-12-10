import { expect, it, vi } from "vitest"
import { render, screen, fireEvent } from "@testing-library/react"
import {
  optionGroupKey,
  type PlanningOptionGroup,
} from "@/modules/agent/planning-contracts"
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

it("scopes duplicate groupIds per message and allows collaborator selection undo without whole-journey undo", () => {
  const onAdopt = vi.fn()
  const onUndoSelection = vi.fn().mockResolvedValue(undefined)
  const day1: PlanningOptionGroup = {
    kind: "route_bundle",
    groupId: "daily-routes",
    options: [
      { id: "kiyomizu", title: "清水寺", stops: ["清水寺"], adoptPrompt: "清水寺" },
    ],
  }
  const day2: PlanningOptionGroup = {
    kind: "route_bundle",
    groupId: "daily-routes",
    options: [
      { id: "nishiki", title: "锦市场", stops: ["锦市场"], adoptPrompt: "锦市场" },
    ],
  }
  render(
    <PlanningDrawer
      activeSteps={[]}
      liveOptionGroups={[]}
      selectedOptions={{
        [optionGroupKey("m1", "daily-routes")]: {
          optionId: "kiyomizu",
          optionIds: ["kiyomizu"],
          appliedRevision: 2,
          canReplace: true,
        },
      }}
      choiceDrafts={{}}
      adopting={false}
      revision={2}
      canUndo={false}
      canUndoSelection={true}
      onEditChoices={vi.fn()}
      onAdopt={onAdopt}
      onPreview={vi.fn()}
      onUndoSelection={onUndoSelection}
      onViewItinerary={vi.fn()}
      messages={[
        {
          id: "m1",
          role: "assistant",
          content: "第一天",
          appliedRevision: null,
          optionGroups: [day1],
        },
        {
          id: "m2",
          role: "assistant",
          content: "第二天",
          appliedRevision: null,
          optionGroups: [day2],
        },
      ]}
      draft=""
      onDraftChange={vi.fn()}
      phase="ready"
      partial=""
      activity=""
      error={null}
      onUndo={vi.fn()}
      onSend={vi.fn()}
      onStop={vi.fn()}
      onClear={vi.fn()}
      onReload={vi.fn()}
      onClose={vi.fn()}
    />
  )
  expect(screen.getByRole("button", { name: /清水寺/ })).toHaveAttribute(
    "aria-pressed",
    "true"
  )
  expect(screen.getByRole("button", { name: /锦市场/ })).toHaveAttribute(
    "aria-pressed",
    "false"
  )
  fireEvent.click(screen.getByRole("button", { name: /锦市场/ }))
  expect(onAdopt).toHaveBeenCalledWith("m2", day2, ["nishiki"], undefined)
  fireEvent.click(screen.getByRole("button", { name: "撤销本次调整" }))
  expect(onUndoSelection).toHaveBeenCalledWith("m1", "daily-routes")
})
