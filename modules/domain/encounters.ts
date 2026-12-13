export type MapPosition = { lat: number; lng: number }
export type EncounterViewport = {
  west: number
  south: number
  east: number
  north: number
  zoom: number
}
export type Author = { id: string; name: string; image: string | null }
export type MapPreview = {
  coverUrl: string | null
  dateRange: { start: string; end: string } | null
  route: MapPosition[]
}
export type Encounter = MapPreview & {
  id: string
  title: string
  author: Author
  anchor: MapPosition | null
  spanKm: number
  likeCount: number
  commentCount: number
  bookmarkCount: number
  viewerBookmarked: boolean
}
export type JourneyNote = {
  id: string
  author: Author
  body: string
  createdAt: string
}
export type EncounterDetail = Encounter & {
  description: string
  viewerLiked: boolean
  events: {
    id: string
    title: string
    body: string
    date: string
    time: string | null
    place: string | null
    point: MapPosition | null
    photos: { assetId: string; url: string; caption: string }[]
  }[]
  comments: JourneyNote[]
}
export function encounterTier(zoom: number) {
  return zoom < 6 ? 0 : zoom < 9.5 ? 1 : zoom < 12.8 ? 2 : 3
}
