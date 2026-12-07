import rows from "./data/airports.json"
import connections from "./data/routes.json"
import { kmBetween, type Coordinate } from "./shared"

export type Airport = {
  iata: string
  name: string
  city: string
  country: string
  lat: number
  lng: number
  timeZone: string | null
}
const airports: Airport[] = Object.entries(rows).map(([iata, row]) => {
  const [name, city, country, lat, lng, timeZone] = row as [
    string,
    string,
    string,
    number,
    number,
    string | null,
  ]
  return { iata, name, city, country, lat, lng, timeZone }
})
const byCode = new Map(airports.map((a) => [a.iata, a]))
const routes: Record<string, string> = connections
export const historicalDirect = (a: Airport, b: Airport) =>
  (routes[a.iata] ?? "").split(" ").includes(b.iata)
const normalize = (s: string) =>
  s
    .normalize("NFKD")
    .replace(/\p{Mark}/gu, "")
    .trim()
    .toLowerCase()
export function cityAirports(city: string, iata?: string) {
  if (iata) {
    const a = byCode.get(iata)
    return a ? [a] : []
  }
  const match = normalize(city)
  return airports.filter(
    (a) => normalize(a.city) === match || a.iata === city.toUpperCase()
  )
}
export function nearbyAirports(p: Coordinate, maxKm = 90) {
  return airports
    .map((a) => ({ a, km: kmBetween(a, p) }))
    .filter((x) => x.km <= maxKm)
    .sort((a, b) => a.km - b.km)
    .map((x) => x.a)
}
