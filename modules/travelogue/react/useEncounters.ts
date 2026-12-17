"use client"
import { useEffect, useMemo, useRef } from "react"
import { createStore, useStore } from "zustand"
import type { EncounterPanel } from "../contracts"
import type {
  EncounterDetail,
  EncounterViewport,
} from "@/modules/domain/encounters"
import {
  encounterApi,
  RecordingApiError,
} from "../adapters/recording-api-client"

const preference = "periplus.map.encounters"
type State = EncounterPanel & {
  bounds: EncounterViewport | null
  revision: number
}

function createSession(userId: string) {
  const api = encounterApi(userId)
  const store = createStore<State>((set, get) => {
    async function update(
      write: (current: EncounterDetail) => Promise<Partial<EncounterDetail>>
    ) {
      const { detail, busy } = get()
      if (!detail || busy) return false
      set({ busy: true, failed: false })
      try {
        const changes = await write(detail)
        const next = { ...detail, ...changes }
        set((state) => ({
          ...(state.detail === detail && { detail: next }),
          markers: state.markers.map((item) =>
            item.id === next.id ? { ...item, ...changes } : item
          ),
          ...(changes.viewerBookmarked !== undefined && {
            bookmarks: next.viewerBookmarked
              ? [next, ...state.bookmarks.filter((item) => item.id !== next.id)]
              : state.bookmarks.filter((item) => item.id !== next.id),
          }),
        }))
        return true
      } catch (error) {
        if (error instanceof RecordingApiError && error.status === 404) {
          set((state) => ({
            revision: state.revision + 1,
            ...(state.detail === detail && { detail: null, failed: true }),
          }))
        } else if (get().detail === detail) set({ failed: true })
        return false
      } finally {
        set({ busy: false })
      }
    }
    return {
      userId,
      enabled: false,
      markers: [],
      bookmarks: [],
      zoom: 0,
      bounds: null,
      selected: null,
      detail: null,
      focus: null,
      failed: false,
      mapFailed: false,
      bookmarksFailed: false,
      busy: false,
      revision: 0,
      viewport: (bounds) => set({ bounds }),
      toggle: () => {
        const enabled = !get().enabled
        localStorage.setItem(preference, String(enabled))
        set({ enabled })
      },
      open: (selected) =>
        set({ selected, detail: null, focus: null, failed: false }),
      close: () =>
        set({ selected: null, detail: null, focus: null, failed: false }),
      locate: (point) => set({ focus: { ...point } }),
      like: () =>
        update(async (d) => {
          const { liked, likeCount } = await api.like(d.id, !d.viewerLiked)
          return { viewerLiked: liked, likeCount }
        }),
      bookmark: () =>
        update(async (d) => {
          const { bookmarked, bookmarkCount } = await api.bookmark(
            d.id,
            !d.viewerBookmarked
          )
          return { viewerBookmarked: bookmarked, bookmarkCount }
        }),
      comment: (body) =>
        update(async (d) => {
          const { comment, commentCount } = await api.comment(d.id, body)
          return { comments: [...d.comments, comment], commentCount }
        }),
      remove: (id) =>
        update(async (d) => {
          const { commentCount } = await api.remove(id)
          return {
            comments: d.comments.filter((n) => n.id !== id),
            commentCount,
          }
        }),
    }
  })
  return { api, store }
}

function viewportKey(bounds: EncounterViewport) {
  return [
    bounds.west.toFixed(4),
    bounds.south.toFixed(4),
    bounds.east.toFixed(4),
    bounds.north.toFixed(4),
    bounds.zoom.toFixed(2),
  ].join(",")
}

export function useEncounters(userId: string, library = false): EncounterPanel {
  const { api, store } = useMemo(() => createSession(userId), [userId])
  const state = useStore(store)
  const { bounds, selected, enabled, revision } = state
  const lastMapQuery = useRef<string | null>(null)
  useEffect(() => {
    lastMapQuery.current = null
  }, [api])
  useEffect(() => {
    store.setState({ enabled: localStorage.getItem(preference) !== "false" })
  }, [store])
  useEffect(() => {
    if (!enabled) {
      lastMapQuery.current = null
      return
    }
    if (!bounds || selected) return
    const queryKey = `${revision}:${viewportKey(bounds)}`
    if (lastMapQuery.current === queryKey) return
    const controller = new AbortController()
    const timer = setTimeout(async () => {
      try {
        const markers = await api.map(bounds, controller.signal)
        if (!controller.signal.aborted) {
          lastMapQuery.current = queryKey
          store.setState({ markers, mapFailed: false, zoom: bounds.zoom })
        }
      } catch {
        if (!controller.signal.aborted)
          store.setState({ markers: [], mapFailed: true })
      }
    }, 350)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [api, store, bounds, enabled, selected, revision])
  useEffect(() => {
    if (!library) return
    const controller = new AbortController()
    const { signal } = controller
    api.saved(signal).then(
      (bookmarks) => {
        if (!signal.aborted)
          store.setState({ bookmarks, bookmarksFailed: false })
      },
      () => {
        if (!signal.aborted) store.setState({ bookmarksFailed: true })
      }
    )
    return () => controller.abort()
  }, [api, store, library, revision])
  useEffect(() => {
    if (!selected) return
    const controller = new AbortController()
    const { signal } = controller
    api.read(selected.id, signal).then(
      (detail) => {
        if (!signal.aborted) store.setState({ detail })
      },
      (error) => {
        if (!signal.aborted)
          store.setState((state) => ({
            failed: true,
            ...(error instanceof RecordingApiError &&
              error.status === 404 && {
                revision: state.revision + 1,
              }),
          }))
      }
    )
    return () => controller.abort()
  }, [api, store, selected])
  return state
}
