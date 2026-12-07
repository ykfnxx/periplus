import type { JourneySnapshot, JourneyEvent } from "@/modules/domain/contracts"

const NOW = "2026-10-29T00:00:00.000Z"

export function eventFixture(id: string, ownerId = "owner"): JourneyEvent {
  return {
    id,
    stage: "RECORDED",
    title: "",
    body: "",
    category: "VISIT",
    date: "2026-10-29",
    time: null,
    timeZone: null,
    location: null,
    source: { userId: ownerId, name: "Owner", image: null },
    canEdit: true,
    canRemove: true,
    photos: [],
    receipts: [],
    createdAt: NOW,
    updatedAt: NOW,
  }
}

export function journeyFixture(
  ownerId = "owner",
  id = "journey"
): JourneySnapshot {
  return {
    id,
    ownerId,
    role: "OWNER",
    revision: 1,
    title: "一段旅程",
    description: "",
    status: "DRAFT",
    planBaselineRevision: null,
    visibility: "PRIVATE",
    events: [],
    createdAt: NOW,
    updatedAt: NOW,
  }
}

export function transitJourneyFixture(
  ownerId = "owner",
  id = "journey"
): JourneySnapshot {
  const journey = journeyFixture(ownerId, id)
  const startLocation = {
    name: "西湖",
    address: null,
    coordinates: {
      lat: 30.25,
      lng: 120.15,
      coordinateSystem: "GCJ02" as const,
    },
  }
  const endLocation = {
    name: "湖边茶室",
    address: null,
    coordinates: {
      lat: 30.251,
      lng: 120.151,
      coordinateSystem: "GCJ02" as const,
    },
  }
  const start = {
    ...eventFixture(`${id}-start`, ownerId),
    title: "西湖",
    category: "VISIT" as const,
    location: startLocation,
    startAt: "2026-10-29T01:00:00.000Z",
    endAt: "2026-10-29T02:00:00.000Z",
  }
  const end = {
    ...eventFixture(`${id}-end`, ownerId),
    title: "湖边茶室",
    category: "MEAL" as const,
    location: endLocation,
    startAt: "2026-10-29T02:10:00.000Z",
    endAt: "2026-10-29T03:00:00.000Z",
  }
  const transit: JourneyEvent = {
    ...eventFixture(`${id}-transit`, ownerId),
    title: "步行",
    category: "TRANSIT",
    startAt: "2026-10-29T02:00:00.000Z",
    endAt: "2026-10-29T02:10:00.000Z",
    transit: {
      fromName: "西湖",
      toName: "湖边茶室",
      fromLocation: startLocation,
      toLocation: endLocation,
      transportMode: "WALK",
      distanceMeters: 150,
    },
  }
  journey.events = [start, transit, end]
  return journey
}
