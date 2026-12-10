import { fireEvent, render, screen, within } from "@testing-library/react"
import { expect, it, vi } from "vitest"
import { useState } from "react"
import PlanningOptionDeck from "@/modules/agent/ui/PlanningOptionDeck"
import PlanningTrace from "@/modules/agent/ui/PlanningTrace"
import type { PlanningOptionGroup } from "@/modules/agent/planning-contracts"

it("switches the selected card to the head and retains focusable alternatives", () => {
  const preview = vi.fn()
  const group: PlanningOptionGroup = {
    kind: "route_bundle",
    groupId: "g",
    options: ["京都", "奈良", "大阪"].map((title, i) => ({
      id: title,
      title,
      stops: [title],
      adoptPrompt: title,
      preview: { points: [{ label: title, lat: 34 + i, lng: 135 }] },
    })),
  }
  function Harness() {
    const [ids, setIds] = useState<string[]>([])
    return (
      <PlanningOptionDeck
        group={group}
        selected={
          ids.length
            ? {
                optionId: ids[0],
                optionIds: ids,
                appliedRevision: 2,
                canReplace: true,
              }
            : undefined
        }
        choices={undefined}
        disabled={false}
        onEdit={vi.fn()}
        onAdopt={setIds}
        onPreview={preview}
      />
    )
  }
  render(<Harness />)
  const track = within(screen.getByLabelText("备选方案"))
  fireEvent.mouseEnter(track.getByRole("button", { name: /奈良/ }))
  expect(preview).toHaveBeenLastCalledWith(group.options[1].preview)
  fireEvent.click(track.getByRole("button", { name: /奈良/ }))
  expect(track.getAllByRole("button")).toHaveLength(3)
  expect(track.getAllByRole("button")[0]).toHaveTextContent("奈良")
  expect(track.getAllByRole("button")[0]).toHaveFocus()
  fireEvent.click(track.getByRole("button", { name: /大阪/ }))
  expect(track.getAllByRole("button")[0]).toHaveTextContent("大阪")
  expect(track.getByRole("button", { name: /奈良/ })).toHaveAttribute(
    "aria-pressed",
    "false"
  )
})

it("preserves group-scoped chip choices and submits their values together", () => {
  const adopt = vi.fn()
  const group: PlanningOptionGroup = {
    kind: "constraint_chips",
    groupId: "chips",
    groups: [
      {
        id: "days",
        label: "天数",
        chips: [{ id: "a", label: "两天", value: "共两天" }],
      },
      { id: "style", label: "节奏", chips: [{ id: "a", label: "慢游" }] },
    ],
  }
  function Harness() {
    const [ids, setIds] = useState<string[]>([])
    return (
      <PlanningOptionDeck
        group={group}
        choices={ids}
        disabled={false}
        onEdit={setIds}
        onAdopt={adopt}
        onPreview={vi.fn()}
      />
    )
  }
  render(<Harness />)
  fireEvent.click(screen.getByRole("button", { name: "两天" }))
  expect(screen.getByRole("button", { name: "开始规划" })).toBeDisabled()
  fireEvent.click(screen.getByRole("button", { name: "慢游" }))
  fireEvent.click(screen.getByRole("button", { name: "开始规划" }))
  expect(adopt).toHaveBeenCalledWith(
    [JSON.stringify(["days", "a"]), JSON.stringify(["style", "a"])],
    "共两天、慢游"
  )
})

it("shows live tool progress and collapses the completed trace into an expandable summary", () => {
  const steps = [
    {
      toolName: "periplus_search_place",
      target: "京都站",
      isError: false,
      durationMs: 80,
    },
  ]
  const view = render(<PlanningTrace steps={steps} activity="正在查找地点" />)
  expect(screen.getByRole("status")).toHaveTextContent("查找地点 · 京都站")
  view.rerender(<PlanningTrace steps={steps} />)
  const details = screen.getByText("执行了 1 步").closest("details")!
  expect(details.open).toBe(false)
  fireEvent.click(screen.getByText("执行了 1 步"))
  expect(details.open).toBe(true)
})

it("shows the transit schedule and previews its stations on keyboard focus", () => {
  const onPreview = vi.fn()
  const trip = {
    id: "g1",
    line: "G7302",
    transportMode: "TRAIN" as const,
    departureTime: "09:10",
    arrivalTime: "10:20",
    fromStation: "杭州东",
    toStation: "上海虹桥",
    durationText: "70 分钟",
    adoptPrompt: "选 G7302",
    preview: { points: [{ label: "杭州东", lat: 30, lng: 120 }] },
  }
  render(
    <PlanningOptionDeck
      group={{ kind: "transit_option", groupId: "rail", options: [trip] }}
      disabled={false}
      onEdit={vi.fn()}
      onAdopt={vi.fn()}
      onPreview={onPreview}
    />
  )
  const card = screen.getByRole("button", { name: /G7302/ })
  expect(card).toHaveClass("journal-card-transit")
  expect(card).toHaveTextContent("杭州东")
  expect(card).toHaveTextContent("10:20")
  fireEvent.focus(card)
  expect(onPreview).toHaveBeenCalledWith(trip.preview)
})

it("submits checked places together only when the user applies the selection", () => {
  const adopt = vi.fn()
  const group: PlanningOptionGroup = {
    kind: "place_choice",
    groupId: "p",
    multiSelect: true,
    options: ["清水寺", "天龙寺"].map((id) => ({
      id,
      title: id,
      distanceText: "2 公里",
      durationText: "1 小时",
      adoptPrompt: id,
    })),
  }
  function Harness() {
    const [ids, setIds] = useState<string[]>([])
    return (
      <PlanningOptionDeck
        group={group}
        choices={ids}
        disabled={false}
        onEdit={setIds}
        onAdopt={adopt}
        onPreview={vi.fn()}
      />
    )
  }
  render(<Harness />)
  fireEvent.click(screen.getByRole("button", { name: /清水寺/ }))
  fireEvent.click(screen.getByRole("button", { name: /天龙寺/ }))
  expect(adopt).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole("button", { name: "采纳 2 站" }))
  expect(adopt).toHaveBeenCalledWith(["天龙寺", "清水寺"])
})
