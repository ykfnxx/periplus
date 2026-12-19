import type {
  EventWeather,
  JourneyEvent,
  PlanningOptionGroup,
} from "@periplus/ui/shared"

const coverDataUri =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='640' height='400'%3E%3Cdefs%3E%3ClinearGradient id='g' x1='0' y1='0' x2='1' y2='1'%3E%3Cstop offset='0%25' stop-color='%23d7e2db'/%3E%3Cstop offset='100%25' stop-color='%23f3e6cf'/%3E%3C/linearGradient%3E%3C/defs%3E%3Crect width='640' height='400' fill='url(%23g)'/%3E%3Cpath d='M0 290 Q180 220 340 270 T640 250 L640 400 L0 400 Z' fill='%23295c53' opacity='.28'/%3E%3Ccircle cx='490' cy='115' r='44' fill='%23c47d43' opacity='.35'/%3E%3C/svg%3E"

const mealDataUri =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='400' height='300'%3E%3Crect width='400' height='300' fill='%23efe3d1'/%3E%3Ccircle cx='200' cy='150' r='74' fill='%23d9b589'/%3E%3Ccircle cx='200' cy='150' r='54' fill='%23fbf7ef'/%3E%3C/svg%3E"

const timestamp = "2026-10-12T01:30:00.000Z"

export const previewEvents: JourneyEvent[] = [
  {
    id: "preview-stop-1",
    stage: "RECORDED",
    category: "VISIT",
    date: "2026-10-12",
    time: "09:30",
    timeZone: "Asia/Shanghai",
    startAt: "2026-10-12T01:30:00.000Z",
    title: "西湖苏堤",
    body: "清晨沿苏堤慢行，湖面起雾，游船刚离岸。",
    location: {
      name: "苏堤春晓",
      address: "浙江省杭州市西湖区",
      city: "杭州",
      coordinates: { lat: 30.2412, lng: 120.1389, coordinateSystem: "WGS84" },
    },
    photos: [
      {
        assetId: "preview-photo-1",
        url: coverDataUri,
        caption: "晨雾中的苏堤",
        isCover: true,
        location: null,
        canEdit: true,
        source: { userId: "u1", name: "林岚", image: null },
      },
    ],
    receipts: [
      {
        id: "preview-receipt-row-1",
        assetId: "preview-receipt-1",
        url: coverDataUri,
        merchant: "湖畔茶社",
        date: "2026-10-12",
        currency: "CNY",
        total: "68.00",
        items: [{ name: "龙井茶", quantity: "2", amount: "68.00" }],
        canEdit: true,
        source: { userId: "u1", name: "林岚", image: null },
      },
    ],
    source: { userId: "u1", name: "林岚", image: null },
    canEdit: true,
    canRemove: true,
    createdAt: timestamp,
    updatedAt: timestamp,
  },
  {
    id: "preview-stop-2",
    stage: "RECORDED",
    category: "MEAL",
    date: "2026-10-12",
    time: "12:15",
    timeZone: "Asia/Shanghai",
    startAt: "2026-10-12T04:15:00.000Z",
    title: "知味观午饭",
    body: "点了一笼小笼和片儿川，靠窗看街景。",
    location: {
      name: "知味观",
      address: "仁和路",
      city: "杭州",
      coordinates: { lat: 30.2561, lng: 120.1632, coordinateSystem: "WGS84" },
    },
    photos: [
      {
        assetId: "preview-photo-2",
        url: mealDataUri,
        caption: "小笼与面",
        isCover: true,
        location: null,
        canEdit: true,
        source: { userId: "u1", name: "林岚", image: null },
      },
    ],
    receipts: [],
    source: { userId: "u1", name: "林岚", image: null },
    canEdit: true,
    canRemove: true,
    createdAt: timestamp,
    updatedAt: timestamp,
  },
  {
    id: "preview-stop-3",
    stage: "PLANNED",
    category: "TRANSIT",
    date: "2026-10-13",
    time: "08:40",
    timeZone: "Asia/Shanghai",
    startAt: "2026-10-13T00:40:00.000Z",
    endAt: "2026-10-13T01:32:00.000Z",
    title: "",
    body: "提前二十分钟进站。",
    location: null,
    photos: [],
    receipts: [],
    transit: {
      transportMode: "TRAIN",
      fromName: "杭州东",
      toName: "上海虹桥",
      line: "G7304",
      durationText: "52 分钟",
      distanceMeters: 159000,
    },
    source: { userId: "u1", name: "林岚", image: null },
    canEdit: true,
    canRemove: true,
    createdAt: timestamp,
    updatedAt: timestamp,
  },
]

export const previewWeather: Record<string, EventWeather> = {
  "preview-stop-1": {
    provider: "open-meteo",
    precision: "HOURLY",
    weatherCode: 1,
    temperatureC: 19,
    matchedAt: "2026-10-12T09:00",
    fetchedAt: timestamp,
  },
}

export const previewOptionGroup: PlanningOptionGroup = {
  groupId: "preview-options-1",
  kind: "route_bundle",
  options: [
    {
      id: "plan-lake-west",
      title: "西湖西线慢游",
      stops: ["郭庄", "茅家埠", "浴鹄湾"],
      stopCount: 3,
      durationText: "3.5 小时",
      walkingText: "步行 4.2 km",
      tag: "人少安静",
      adoptPrompt: "采用西湖西线慢游方案",
    },
    {
      id: "plan-canal-north",
      title: "运河老街半日",
      stops: ["小河直街", "桥西历史街区", "拱宸桥"],
      stopCount: 3,
      durationText: "3 小时",
      walkingText: "步行 3.1 km",
      tag: "街区漫步",
      adoptPrompt: "采用运河老街半日方案",
    },
  ],
}
