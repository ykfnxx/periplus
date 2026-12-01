import { useState } from "react"
import { fireEvent, render, screen, within } from "@testing-library/react"
import { expect, it, vi } from "vitest"
import {
  eventContent,
  type EventDraft,
} from "@/modules/travelogue/model/event-draft"
import EventComposer from "@/modules/travelogue/ui/events/EventComposer"

function setup(initial: Partial<EventDraft> = {}) {
  const change = vi.fn()
  function Editor() {
    const [draft, setDraft] = useState({ ...eventContent(), ...initial })
    return (
      <EventComposer
        draft={draft}
        files={[]}
        photos={[]}
        uploads={[]}
        busy={false}
        onFiles={() => {}}
        onPickLocation={() => {}}
        onChange={(next) => {
          setDraft(next)
          change(next)
        }}
      />
    )
  }
  render(<Editor />)
  return change
}

it("restores entered title and endpoints when switching categories before saving", () => {
  setup({ title: "湖边散步" })
  fireEvent.click(screen.getByRole("button", { name: "交通" }))
  fireEvent.change(screen.getByLabelText("出发地"), {
    target: { value: "苏州北" },
  })
  fireEvent.click(screen.getByRole("button", { name: "用餐" }))
  expect(screen.getByLabelText("记录标题")).toHaveValue("湖边散步")
  fireEvent.click(screen.getByRole("button", { name: "交通" }))
  expect(screen.getByLabelText("出发地")).toHaveValue("苏州北")
})

it("swaps linked endpoint identities together with their names and coordinates", () => {
  const station = {
    name: "苏州北",
    address: null,
    coordinates: {
      lat: 31.42,
      lng: 120.65,
      coordinateSystem: "WGS84" as const,
    },
  }
  const change = setup({
    category: "TRANSIT",
    transit: {
      fromName: "苏州北",
      toName: "湖州",
      fromEventId: "one",
      toEventId: "two",
      fromLocation: station,
      toLocation: null,
      transportMode: "TRAIN",
    },
  })
  fireEvent.click(screen.getByRole("button", { name: "互换出发地与目的地" }))
  expect(change.mock.lastCall?.[0].transit).toMatchObject({
    fromName: "湖州",
    toName: "苏州北",
    fromEventId: "two",
    toEventId: "one",
    fromLocation: null,
    toLocation: station,
  })
})

it("discards cancelled transit details and applies only confirmed values", () => {
  const change = setup({
    category: "TRANSIT",
    transit: { line: "G7302", durationText: "48 分钟", distanceMeters: 159000 },
  })
  const open = () =>
    fireEvent.click(screen.getByRole("button", { name: /G7302/ }))
  open()
  let sheet = within(screen.getByRole("dialog", { name: "班次与里程" }))
  fireEvent.change(sheet.getByLabelText("班次 / 线路"), {
    target: { value: "G123" },
  })
  fireEvent.click(sheet.getByRole("button", { name: "取消" }))
  expect(change).not.toHaveBeenCalled()
  open()
  sheet = within(screen.getByRole("dialog", { name: "班次与里程" }))
  expect(sheet.getByLabelText("班次 / 线路")).toHaveValue("G7302")
  fireEvent.change(sheet.getByLabelText("距离（公里）"), {
    target: { value: "123.456" },
  })
  fireEvent.click(sheet.getByRole("button", { name: "完成" }))
  expect(change.mock.lastCall?.[0].transit).toMatchObject({
    line: "G7302",
    durationText: "48 分钟",
    distanceMeters: 123456,
  })
})
