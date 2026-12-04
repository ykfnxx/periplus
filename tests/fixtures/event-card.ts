import type { JourneySnapshot } from "@/modules/domain/contracts"
import { eventFixture, journeyFixture, transitJourneyFixture } from "./journey"

const transit = transitJourneyFixture().events[1]

export const eventCardJourney: JourneySnapshot = {
  ...journeyFixture(),
  events: [
    {
      ...eventFixture("lake"),
      location: {
        name: "长桥",
        city: "杭州",
        address: null,
        coordinates: null,
      },
    },
    {
      ...transit,
      id: "bus",
      date: "2026-10-18",
      time: "10:20",
      timeZone: "Asia/Shanghai",
      startAt: "2026-10-18T10:20:00+08:00",
      endAt: "2026-10-18T11:00:00+08:00",
      transit: {
        fromName: "长桥",
        toName: "灵隐寺",
        transportMode: "BUS",
        line: "7路",
        distanceMeters: 6500,
      },
    },
    eventFixture("temple"),
    { ...eventFixture("unlocated"), body: "旅途中写下的随记" },
  ],
}
