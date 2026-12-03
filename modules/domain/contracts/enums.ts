export const TARGET_JOURNEY_STATUSES = ["DRAFT", "ACTIVE", "COMPLETED"] as const

export const TARGET_JOURNEY_VISIBILITIES = [
  "PRIVATE",
  "UNLISTED",
  "PUBLIC",
] as const

export const TARGET_TRANSPORT_MODES = [
  "FLIGHT",
  "TRAIN",
  "CAR",
  "BUS",
  "WALK",
  "TAXI",
  "SUBWAY",
  "RENTAL",
] as const

export const TARGET_COORDINATE_SYSTEMS = [
  "WGS84",
  "GCJ02",
  "BD09",
  "LOCAL",
] as const

export const TARGET_ASSET_KINDS = ["IMAGE", "VIDEO", "AUDIO", "FILE"] as const
