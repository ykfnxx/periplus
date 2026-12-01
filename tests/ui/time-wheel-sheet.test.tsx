import { fireEvent, render, screen, within } from "@testing-library/react"
import { expect, it, vi } from "vitest"
import { eventContent } from "@/modules/travelogue/model/event-draft"
import TimeWheelSheet from "@/modules/travelogue/ui/events/TimeWheelSheet"

const base = { ...eventContent(), date: "2024-02-29", timeZone: "Asia/Tokyo" }
const list = (name: string) => screen.getByRole("listbox", { name })

it("clamps leap day, retains date-only precision and cancellation discards all wheel edits", () => {
  const onConfirm = vi.fn()
  const onCancel = vi.fn()
  render(
    <TimeWheelSheet
      draft={base}
      timeExplicit
      onConfirm={onConfirm}
      onCancel={onCancel}
    />
  )
  fireEvent.keyDown(list("年份"), { key: "ArrowDown" })
  expect(
    within(list("日期")).getByRole("option", { selected: true })
  ).toHaveAccessibleName("28日")
  expect(
    within(list("小时")).getByRole("option", { selected: true })
  ).toHaveAccessibleName("不设时刻")
  fireEvent.keyDown(list("年份"), { key: "Escape" })
  expect(onCancel).toHaveBeenCalledOnce()
  expect(onConfirm).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole("button", { name: "完成" }))
  expect(onConfirm).toHaveBeenCalledWith({ ...base, date: "2025-02-28" }, true)
})

it("defaults a transit arrival over midnight in the trip zone and keeps the original departure instant", () => {
  const onConfirm = vi.fn()
  const draft = {
    ...base,
    date: "2012-12-31",
    time: "23:40",
    startAt: "2012-12-31T14:40:22.123Z",
    category: "TRANSIT" as const,
  }
  render(
    <TimeWheelSheet
      draft={draft}
      timeExplicit
      onConfirm={onConfirm}
      onCancel={vi.fn()}
    />
  )
  fireEvent.click(screen.getByRole("tab", { name: "到达" }))
  expect(
    within(list("日期")).getByRole("option", { selected: true })
  ).toHaveAccessibleName("1日")
  fireEvent.click(screen.getByRole("button", { name: "完成" }))
  expect(onConfirm).toHaveBeenCalledWith(
    { ...draft, endAt: "2012-12-31T15:40:00.000Z" },
    true
  )
})

it("preserves the original DST overlap instants and can clear just the end", () => {
  const draft = {
    ...base,
    date: "2024-11-03",
    time: "01:15",
    timeZone: "America/New_York",
    startAt: "2024-11-03T06:15:42.000Z",
    endAt: "2024-11-03T06:40:11.000Z",
  }
  const onConfirm = vi.fn()
  render(
    <TimeWheelSheet
      draft={draft}
      timeExplicit
      onConfirm={onConfirm}
      onCancel={vi.fn()}
    />
  )
  fireEvent.click(screen.getByRole("button", { name: "完成" }))
  expect(onConfirm).toHaveBeenLastCalledWith(draft, true)
  fireEvent.click(screen.getByRole("tab", { name: "结束" }))
  fireEvent.click(screen.getByRole("button", { name: "清除结束时间" }))
  fireEvent.click(screen.getByRole("button", { name: "完成" }))
  expect(onConfirm).toHaveBeenLastCalledWith({ ...draft, endAt: null }, true)
})

it("does not silently convert a nonexistent local time across the spring DST gap", () => {
  const onConfirm = vi.fn()
  render(
    <TimeWheelSheet
      draft={{ ...base, date: "2024-03-10", timeZone: "America/New_York" }}
      timeExplicit
      onConfirm={onConfirm}
      onCancel={vi.fn()}
    />
  )
  fireEvent.click(within(list("小时")).getByRole("option", { name: "02" }))
  fireEvent.click(screen.getByRole("button", { name: "完成" }))
  expect(onConfirm).not.toHaveBeenCalled()
  expect(screen.getByRole("alert")).toHaveTextContent("在当日时区不存在")
})

it("saves a tapped value even while the wheel is still moving toward it", () => {
  const onConfirm = vi.fn()
  render(
    <TimeWheelSheet
      draft={{ ...base, time: "14:15" }}
      timeExplicit
      onConfirm={onConfirm}
      onCancel={vi.fn()}
    />
  )
  const minutes = list("分钟")
  fireEvent.click(within(minutes).getByRole("option", { name: "16" }))
  minutes.scrollTop = 15 * 44 + 4
  fireEvent.scroll(minutes)
  fireEvent.click(screen.getByRole("button", { name: "完成" }))
  expect(onConfirm).toHaveBeenCalledWith(
    expect.objectContaining({ time: "14:16" }),
    true
  )
})
