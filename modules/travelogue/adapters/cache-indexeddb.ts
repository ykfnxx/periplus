import type {
  EventWeather,
  JourneyAtlas,
  JourneySnapshot,
} from "@/modules/domain/contracts"
import { patchJourneyAtlas } from "@/modules/domain/journey-atlas"
import { weatherInput } from "@/modules/domain/weather-input"
import type { JourneyReadCache } from "../ports"

const stores = ["journeys", "atlas", "weather", "revisions"] as const
type Store = (typeof stores)[number]
type CachedJourney = { snapshot: JourneySnapshot; usedAt: number }
const epochKey = "periplus-cache-epoch"
let generation = 0

function result<T>(request: IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

async function transaction<T>(
  names: Store[],
  mode: IDBTransactionMode,
  action: (tx: IDBTransaction) => Promise<T>
) {
  const open = indexedDB.open("periplus-cache", 1)
  open.onupgradeneeded = () => {
    for (const name of stores) {
      const store = open.result.createObjectStore(name)
      if (name === "journeys") store.createIndex("recent", ["userId", "usedAt"])
    }
  }
  const db = await result(open)
  db.onversionchange = () => db.close()
  try {
    const tx = db.transaction(names, mode)
    const done = new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve()
      tx.onabort = () =>
        reject(tx.error ?? new Error("Local cache transaction aborted"))
    })
    const [value] = await Promise.all([action(tx), done])
    return value
  } finally {
    db.close()
  }
}

function epoch() {
  try {
    return localStorage.getItem(epochKey)
  } catch {
    return null
  }
}

export function onOtherTabSignOut(reload: () => void) {
  const listener = (event: StorageEvent) => {
    if (event.key === epochKey) reload()
  }
  window.addEventListener("storage", listener)
  return () => window.removeEventListener("storage", listener)
}

export async function clearReadCache() {
  generation++
  try {
    localStorage.setItem(
      epochKey,
      crypto.getRandomValues(new Uint32Array(4)).join("-")
    )
  } catch {
    /* Storage can be disabled in private browsing. */
  }
  if (typeof indexedDB === "undefined") return
  await transaction([...stores], "readwrite", async (tx) => {
    await Promise.all(
      stores.map((name) => result(tx.objectStore(name).clear()))
    )
  }).catch((error) => {
    if (!(error instanceof DOMException) || error.name !== "SecurityError")
      throw error
  })
}

export function createJourneyReadCache(userId: string): JourneyReadCache {
  const opened = generation,
    session = epoch()
  function active() {
    return opened === generation && session === epoch()
  }
  async function run<T>(
    names: Store[],
    mode: IDBTransactionMode,
    fallback: T,
    action: (tx: IDBTransaction) => Promise<T>
  ) {
    if (typeof indexedDB === "undefined" || !active()) return fallback
    try {
      return await transaction(names, mode, async (tx) =>
        active() ? action(tx) : fallback
      )
    } catch (error) {
      if (!(error instanceof DOMException)) throw error
      return fallback // Private browsing or exhausted storage still permits online reads.
    }
  }
  const range = (prefix: string[]) => IDBKeyRange.bound(prefix, [...prefix, []])
  // IndexedDB serializes overlapping read/write transactions across tabs. A per-user
  // sequence gives even two visits in the same millisecond a stable LRU order.
  async function touch(store: IDBObjectStore, snapshot: JourneySnapshot) {
    const recent = store.index("recent")
    const last = await result(recent.openKeyCursor(range([userId]), "prev"))
    const usedAt = last ? Number((last.key as IDBValidKey[])[1]) + 1 : 1
    await result(store.put({ userId, snapshot, usedAt }, [userId, snapshot.id]))
  }
  return {
    userId,
    active,
    journey(id) {
      return run(["journeys"], "readwrite", undefined, async (tx) => {
        const store = tx.objectStore("journeys"),
          key = [userId, id]
        const row: CachedJourney | undefined = await result(store.get(key))
        if (row) await touch(store, row.snapshot)
        return row?.snapshot
      })
    },
    saveJourney(snapshot) {
      return run(
        ["journeys", "atlas", "revisions"],
        "readwrite",
        undefined,
        async (tx) => {
          const journeys = tx.objectStore("journeys"),
            key = [userId, snapshot.id]
          const old: CachedJourney | undefined = await result(journeys.get(key))
          if (old && old.snapshot.revision > snapshot.revision) return
          if (old && old.snapshot.role !== snapshot.role)
            await result(tx.objectStore("revisions").delete(range(key)))
          await touch(journeys, snapshot)
          if (!old && (await result(journeys.count(range([userId])))) > 50) {
            const oldest = await result(
              journeys.index("recent").getKey(range([userId]))
            )
            const key = oldest as [string, string]
            await result(journeys.delete(key))
            await result(tx.objectStore("revisions").delete(range(key)))
          }
          const store = tx.objectStore("atlas")
          const atlas: JourneyAtlas | undefined = await result(
            store.get(userId)
          )
          if (atlas)
            await result(store.put(patchJourneyAtlas(atlas, snapshot), userId))
        }
      )
    },
    clearAccount() {
      return run([...stores], "readwrite", undefined, async (tx) => {
        const keys = range([userId])
        for (const name of stores) {
          tx.objectStore(name).delete(name === "atlas" ? userId : keys)
        }
      })
    },
    removeJourney(id) {
      return run([...stores], "readwrite", undefined, async (tx) => {
        const journeys = tx.objectStore("journeys"),
          key = [userId, id]
        const old: CachedJourney | undefined = await result(journeys.get(key))
        for (const event of old?.snapshot.events ?? [])
          tx.objectStore("weather").delete([userId, weatherInput(event)])
        await result(journeys.delete(key))
        await result(tx.objectStore("revisions").delete(range(key)))
        const store = tx.objectStore("atlas"),
          atlas: JourneyAtlas | undefined = await result(store.get(userId))
        if (atlas)
          await result(
            store.put(
              {
                journeys: atlas.journeys.filter((j) => j.id !== id),
                photos: atlas.photos.filter((p) => p.journeyId !== id),
              },
              userId
            )
          )
      })
    },
    atlas: () =>
      run(["atlas"], "readonly", undefined, (tx) =>
        result<JourneyAtlas | undefined>(tx.objectStore("atlas").get(userId))
      ),
    saveAtlas(atlas) {
      return run(
        ["atlas", "journeys", "revisions", "weather"],
        "readwrite",
        undefined,
        async (tx) => {
          const visible = new Map(atlas.journeys.map((j) => [j.id, j]))
          const journeys = tx.objectStore("journeys")
          const rows: CachedJourney[] = await result(
            journeys.getAll(range([userId]))
          )
          for (const { snapshot } of rows) {
            const entry = visible.get(snapshot.id)
            if (
              entry &&
              entry.role === snapshot.role &&
              entry.revision < snapshot.revision
            ) {
              atlas = patchJourneyAtlas(atlas, snapshot)
            }
            if (
              !entry ||
              entry.role !== snapshot.role ||
              entry.revision > snapshot.revision
            ) {
              await result(journeys.delete([userId, snapshot.id]))
              if (!entry || entry.role !== snapshot.role) {
                tx.objectStore("revisions").delete(range([userId, snapshot.id]))
                for (const event of snapshot.events)
                  tx.objectStore("weather").delete([
                    userId,
                    weatherInput(event),
                  ])
              }
            }
          }
          await result(tx.objectStore("atlas").put(atlas, userId))
        }
      )
    },
    weather(keys) {
      return run(
        ["weather"],
        "readonly",
        new Map<string, EventWeather>(),
        async (tx) => {
          const hits = new Map<string, EventWeather>()
          await Promise.all(
            keys.map(async (key) => {
              const value = await result<EventWeather | undefined>(
                tx.objectStore("weather").get([userId, key])
              )
              if (value) hits.set(key, value)
            })
          )
          return hits
        }
      )
    },
    saveWeather(entries) {
      return run(["weather"], "readwrite", undefined, async (tx) => {
        for (const [key, value] of entries)
          tx.objectStore("weather").put(value, [userId, key])
      })
    },
    revision(id, rev, role) {
      return run(["revisions"], "readonly", undefined, (tx) =>
        result<JourneySnapshot | undefined>(
          tx.objectStore("revisions").get([userId, id, rev, role])
        )
      )
    },
    saveRevision(snapshot) {
      return run(["revisions"], "readwrite", undefined, async (tx) => {
        await result(
          tx
            .objectStore("revisions")
            .put(snapshot, [
              userId,
              snapshot.id,
              snapshot.revision,
              snapshot.role,
            ])
        )
      })
    },
  }
}
