import { afterEach, describe, expect, it, vi } from "vitest"
import type {
  JourneyAtlas,
  JourneySnapshot,
  JourneyMutation,
  SharePreview,
  ShareStatus,
} from "@/modules/domain/contracts"
import {
  RecordingApiError,
  type RecordingApi,
  type DraftStorage,
  type JourneyReadCache,
} from "@/modules/travelogue/ports"
import { createRecordingStore } from "@/modules/travelogue/application/recording-session"
import { createDraftSession } from "@/modules/travelogue/application/draft-session"
import { createLocalDraft } from "@/modules/travelogue/application/draft-library"
import { createReceiptImport } from "@/modules/travelogue/application/receipt-import"
import { createSharingSession } from "@/modules/travelogue/application/sharing"
import { createLibrarySession } from "@/modules/travelogue/application/library"
import { createPhotoActions } from "@/modules/travelogue/application/photos"
import { eventFixture } from "@/tests/fixtures/journey"
import { authenticate } from "@/modules/auth/application/authenticate"
import { createInvitationActions } from "@/modules/travelogue/application/invitation"

afterEach(() => vi.restoreAllMocks())

const journey: JourneySnapshot = {
  id: "journey",
  ownerId: "owner",
  role: "OWNER",
  revision: 1,
  title: "杭州",
  description: "",
  status: "ACTIVE",
  planBaselineRevision: null,
  visibility: "PRIVATE",
  events: [],
  createdAt: "2026-11-14T00:00:00Z",
  updatedAt: "2026-11-14T00:00:00Z",
}
const apiWith = (methods: Partial<RecordingApi>) =>
  ({
    weather: vi
      .fn()
      .mockResolvedValue({ journeyId: "journey", revision: 1, events: [] }),
    ...methods,
  }) as RecordingApi
function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

describe("business workflows without React or DOM", () => {
  it("runs with no browser globals", () => {
    expect(typeof window).toBe("undefined")
    expect(typeof document).toBe("undefined")
  })
  it("keeps the latest journey load when an older request completes later", async () => {
    const first = deferred<JourneySnapshot>()
    const get = vi
      .fn()
      .mockReturnValueOnce(first.promise)
      .mockResolvedValueOnce({ ...journey, revision: 2 })
    const store = createRecordingStore(journey.id, apiWith({ get }))
    const pending = store.getState().load()
    await store.getState().load()
    first.resolve(journey)
    await pending
    expect(store.getState().journey?.revision).toBe(2)
  })
  it.each([403, 404])(
    "shows a cached snapshot while validating and evicts it on HTTP %s",
    async (status) => {
      const gate = deferred<void>()
      const get = vi.fn(async () => {
        await gate.promise
        throw new RecordingApiError("Access lost", status)
      })
      const cache = {
        userId: "owner",
        active: () => true,
        journey: async () => journey,
        removeJourney: vi.fn(),
      } as unknown as JourneyReadCache
      const store = createRecordingStore(
        journey.id,
        apiWith({ get }),
        undefined,
        { cache }
      )
      const pending = store.getState().load()
      await vi.waitFor(() => expect(store.getState().journey).toEqual(journey))
      expect(store.getState().loading).toBe(false)
      expect(get).toHaveBeenCalledWith(journey.id, journey, "owner")
      gate.resolve()
      await pending
      expect(cache.removeJourney).toHaveBeenCalledWith(journey.id)
      expect(store.getState().journey).toBeNull()
      expect(store.getState().error).toBe("Access lost")
    }
  )
  it.each([401, 403, 404])(
    "refetches the directory after library access returns following HTTP %s",
    async (status) => {
      let atlas: JourneyAtlas | undefined = { journeys: [], photos: [] }
      const cache = {
        userId: "owner",
        active: () => true,
        atlas: async () => atlas,
        saveAtlas: async (value: JourneyAtlas) => {
          atlas = value
        },
        clearAccount: async () => {
          atlas = undefined
        },
      } as JourneyReadCache
      const list = vi
        .fn()
        .mockResolvedValue([{ id: journey.id, title: journey.title }])
      const api = apiWith({
        list,
        atlas: vi
          .fn()
          .mockRejectedValue(new RecordingApiError("Please sign in", status)),
      })
      const library = createLibrarySession(api, undefined, { cache })
      await library.load()
      expect(library.getState().error).toBe("Please sign in")
      // Reopen a bookmark after signing back in, without a visit to the library.
      const recording = createRecordingStore(journey.id, api, journey, {
        cache,
      })
      await recording.getState().loadDirectory()
      expect(list).toHaveBeenCalledWith("owner")
      expect(recording.getState().directory.journeys).toMatchObject([
        { id: journey.id },
      ])
    }
  )
  it("keeps a member's write denial visible after verifying current read access", async () => {
    const eviction = deferred<void>()
    const member = { ...journey, role: "MEMBER" as const }
    const cache = {
      userId: "member",
      active: () => true,
      journey: async () => undefined,
      removeJourney: vi.fn(() => eviction.promise),
      saveJourney: vi.fn(),
    } as unknown as JourneyReadCache
    const get = vi.fn().mockResolvedValue(member)
    const message = "Members may change only their own content"
    const store = createRecordingStore(
      journey.id,
      apiWith({
        get,
        command: vi.fn().mockRejectedValue(new RecordingApiError(message, 403)),
      }),
      member,
      { cache }
    )
    const denied = expect(
      store
        .getState()
        .mutate({ name: "journey.update", patch: { title: "Edit" } })
    ).rejects.toThrow(message)
    await vi.waitFor(() =>
      expect(cache.removeJourney).toHaveBeenCalledWith(journey.id)
    )
    expect(get).not.toHaveBeenCalled()
    eviction.resolve()
    await denied
    await vi.waitFor(() =>
      expect(cache.saveJourney).toHaveBeenCalledWith(member)
    )
    expect(store.getState()).toMatchObject({
      journey: member,
      error: message,
      loading: false,
    })
    await store.getState().load()
    expect(store.getState().error).toBeNull()
  })

  it("keeps the published draft when an older save response arrives later", async () => {
    const earlier = deferred<{ journey: JourneySnapshot; replayed: boolean }>()
    const command = vi.fn().mockReturnValueOnce(earlier.promise)
    const onJourneySaved = vi.fn()
    const store = createRecordingStore(
      journey.id,
      apiWith({ command }),
      journey,
      { onJourneySaved }
    )
    const save = store
      .getState()
      .mutate({ name: "journey.update", patch: { title: "New title" } })
    await vi.waitFor(() => expect(command).toHaveBeenCalledOnce())
    const updated = { ...journey, revision: 2, title: "New title" }
    const published = {
      ...updated,
      revision: 3,
      events: [eventFixture("published")],
    }
    store.getState().acceptSavedJourney(published)
    earlier.resolve({ journey: updated, replayed: false })
    await save
    expect(store.getState().journey).toEqual(published)
    expect(onJourneySaved).toHaveBeenCalledOnce()
    expect(onJourneySaved).toHaveBeenCalledWith(published)
  })
  it("does not attach an upload after the journey instance is disposed", async () => {
    const upload = deferred<{ id: string }>()
    const command = vi.fn()
    const store = createRecordingStore(
      journey.id,
      apiWith({
        get: vi.fn().mockResolvedValue(journey),
        upload: vi.fn().mockReturnValue(upload.promise),
        command,
      })
    )
    await store.getState().load()
    store.getState().addFiles("event", [new File(["image"], "test.jpg")])
    await Promise.resolve()
    store.getState().dispose()
    upload.resolve({ id: "asset" })
    await new Promise((done) => setTimeout(done, 0))
    expect(command).not.toHaveBeenCalled()
  })
  it("binds successful uploads once and retries only the failed file", async () => {
    const event = eventFixture("event")
    let current = { ...journey, events: [event] }
    const first = deferred<{ id: string }>()
    const upload = vi
      .fn()
      .mockReturnValueOnce(first.promise)
      .mockImplementationOnce(async (_file, _id, onProgress) => {
        onProgress({ percent: 42 })
        throw new TypeError("offline")
      })
      .mockResolvedValueOnce({ id: "C" })
      .mockResolvedValueOnce({ id: "B" })
    const command = vi.fn(async (_id: string, { command }: JourneyMutation) => {
      if (command.name !== "photos.set") throw new Error("Expected photos.set")
      current = {
        ...current,
        revision: current.revision + 1,
        events: [
          {
            ...event,
            photos: command.photos.map((photo) => ({
              ...photo,
              url: "",
              location: null,
              canEdit: true,
              source: event.source,
              isCover: photo.assetId === command.coverAssetId,
            })),
          },
        ],
      }
      return { journey: current, eventId: event.id, replayed: false }
    })
    const store = createRecordingStore(
      journey.id,
      apiWith({
        get: vi.fn().mockResolvedValue(current),
        upload,
        command,
      })
    )
    await store.getState().load()
    store.getState().addFiles(
      event.id,
      ["A", "B", "C"].map((id) => new File([id], id))
    )
    await vi.waitFor(() => expect(upload).toHaveBeenCalledTimes(3))
    expect(command).not.toHaveBeenCalled()
    first.resolve({ id: "A" })
    await vi.waitFor(() => expect(store.getState().uploads).toHaveLength(1))
    const [failed] = store.getState().uploads
    expect(failed).toMatchObject({ name: "B", status: "failed", progress: 42 })
    expect(command.mock.calls[0][1].command).toMatchObject({
      photos: [{ assetId: "A" }, { assetId: "C" }],
      coverAssetId: "A",
    })
    store.getState().retryUpload(failed.id)
    expect(store.getState().uploads[0]).toMatchObject({
      phase: "queued",
      progress: 0,
    })
    await vi.waitFor(() => expect(store.getState().uploads).toHaveLength(0))
    expect(upload.mock.calls.map(([file]) => file.name)).toEqual([
      "A",
      "B",
      "C",
      "B",
    ])
    expect(upload.mock.calls[3][1]).toBe(upload.mock.calls[1][1])
    expect(command).toHaveBeenCalledTimes(2)
    expect(
      current.events[0].photos.map(({ assetId, isCover }) => [assetId, isCover])
    ).toEqual([
      ["A", true],
      ["C", false],
      ["B", false],
    ])
  })

  it("retries an uncertain photo batch with one original mutation and no new uploads", async () => {
    const event = eventFixture("event")
    const current = { ...journey, events: [event] }
    const upload = vi
      .fn()
      .mockResolvedValueOnce({ id: "A" })
      .mockResolvedValueOnce({ id: "B" })
    const command = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("lost response"))
      .mockResolvedValueOnce({
        journey: current,
        eventId: event.id,
        replayed: true,
      })
    const store = createRecordingStore(
      journey.id,
      apiWith({
        get: vi.fn().mockResolvedValue(current),
        upload,
        command,
      })
    )
    await store.getState().load()
    store.getState().addFiles(
      event.id,
      ["A", "B"].map((id) => new File([id], id))
    )
    await vi.waitFor(() =>
      expect(
        store.getState().uploads.filter((item) => item.status === "failed")
      ).toHaveLength(2)
    )
    store.getState().retryUpload(store.getState().uploads[1].id)
    expect(store.getState().uploads).toMatchObject([
      { phase: "saving", progress: 100 },
      { phase: "saving", progress: 100 },
    ])
    await vi.waitFor(() => expect(store.getState().uploads).toHaveLength(0))
    expect(upload).toHaveBeenCalledTimes(2)
    expect(command).toHaveBeenCalledTimes(2)
    expect(command.mock.calls[1]).toEqual(command.mock.calls[0])
  })

  it("blocks closing a failed local draft, then saves a later complete edit in order", async () => {
    const draft = createLocalDraft("owner", journey)
    const put = vi
      .fn()
      .mockRejectedValueOnce(new Error("disk full"))
      .mockResolvedValue(undefined)
    const session = createDraftSession(
      draft,
      { put } as unknown as DraftStorage,
      apiWith({})
    )
    session.update({ ...draft, content: { ...draft.content, body: "第一版" } })
    expect(await session.beforeClose()).toBe(false)
    expect(session.getState().error).toContain("disk full")
    session.update({ ...draft, content: { ...draft.content, body: "第二版" } })
    expect(await session.beforeClose()).toBe(true)
    expect(put.mock.calls.map(([value]) => value.content.body)).toEqual([
      "第一版",
      "第二版",
    ])
    expect(session.getState().status).toBe("已存本机")
  })
  it("saves manually entered receipt values with the original upload", async () => {
    const upload = vi.fn().mockResolvedValue("asset")
    const save = vi.fn().mockResolvedValue("event")
    const session = createReceiptImport({ upload, save })
    session.choose(new File(["receipt"], "receipt.jpg"))
    await session.submit(null)
    const review = session.getState().review!
    expect(review.assetId).toBe("asset")
    expect(session.getState().error).toBeNull()
    const values = { ...review.values, merchant: "Cafe", total: "12.50" }
    session.edit(values)
    expect(await session.submit(null)).toBe("event")
    expect(save).toHaveBeenCalledWith(
      { assetId: "asset", values },
      null,
      expect.any(String)
    )
    expect(upload).toHaveBeenCalledOnce()
  })
  it("retains an uploaded receipt after OCR failure and replays a failed save with the same key", async () => {
    const upload = vi.fn().mockResolvedValue("asset")
    const recognize = vi.fn().mockRejectedValue(new Error("OCR unavailable"))
    const save = vi
      .fn()
      .mockRejectedValueOnce(new Error("response lost"))
      .mockResolvedValue("event")
    const session = createReceiptImport({ upload, recognize, save })
    session.choose(new File(["receipt"], "receipt.jpg"))
    await session.recognize()
    expect(session.getState().review?.assetId).toBe("asset")
    await session.recognize()
    expect(upload).toHaveBeenCalledOnce()
    session.edit({
      merchant: "已核对",
      date: "",
      total: "12.00",
      currency: "CNY",
      items: [],
    })
    expect(await session.submit(null)).toBeUndefined()
    expect(await session.submit(null)).toBe("event")
    expect(save.mock.calls[0][2]).toBe(save.mock.calls[1][2])
    expect(save.mock.calls[1][0].values.merchant).toBe("已核对")
  })
  it("previews costs locally and publishes, replays and revokes without secure-context randomUUID", async () => {
    const status: ShareStatus = {
      version: 0,
      sourceRevision: 0,
      currentRevision: 1,
      includeCosts: false,
      url: null,
      publishedAt: null,
      revokedAt: null,
      lastMutationId: null,
    }
    const preview: SharePreview = {
      revision: 1,
      includeCosts: true,
      document: {
        title: "杭州",
        description: "",
        authors: [],
        cities: [],
        events: [
          {
            id: "visit",
            category: "VISIT",
            title: "Boat",
            body: "",
            date: "2026-11-14",
            timeLabel: "",
            location: null,
            author: "Owner",
            photos: [],
            costs: ["CNY 12.00"],
            weather: null,
            transit: null,
          },
        ],
      },
      photoUrls: {},
    }
    vi.spyOn(crypto, "randomUUID").mockImplementation(() => {
      throw new Error("randomUUID unavailable on LAN HTTP")
    })
    const revokeShare = vi.fn().mockResolvedValue(status)
    const publishShare = vi
      .fn()
      .mockRejectedValue(new TypeError("response lost"))
    const shareStatus = vi.fn()
    const session = createSharingSession(
      journey.id,
      status,
      preview,
      apiWith({ publishShare, shareStatus, revokeShare })
    )
    expect(session.getState().preview.document.events[0].costs).toEqual([])
    session.changeCosts(true)
    expect(session.getState().preview.document.events[0].costs).toEqual([
      "CNY 12.00",
    ])
    session.changeCosts(false)
    expect(session.getState().preview.document.events[0].costs).toEqual([])
    await session.publish()
    const input = publishShare.mock.calls[0][1]
    expect(input.includeCosts).toBe(false)
    expect(session.getState().pending?.input).toEqual(input)
    shareStatus.mockResolvedValue({
      ...status,
      version: 1,
      url: "https://example.test/share",
      lastMutationId: input.idempotencyKey,
    })
    await session.confirmPending()
    expect(publishShare).toHaveBeenCalledOnce()
    expect(session.getState().pending).toBeNull()
    expect(session.getState().notice).toContain("确认分享发布成功")
    await session.stop()
    expect(revokeShare).toHaveBeenCalledOnce()
    expect(revokeShare.mock.calls[0][1].idempotencyKey).not.toBe(
      input.idempotencyKey
    )
  })
  it("reuses a pending journey creation before correcting the latest title", async () => {
    const create = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("response lost"))
      .mockResolvedValue({ journey })
    const command = vi
      .fn()
      .mockResolvedValue({ journey: { ...journey, title: "新标题" } })
    const session = createLibrarySession(apiWith({ create, command }))
    await expect(session.create("杭州")).rejects.toThrow("response lost")
    expect(await session.create("新标题")).toBe(journey.id)
    expect(create.mock.calls[0][0]).toEqual(create.mock.calls[1][0])
    expect(command.mock.calls[0][1].command).toEqual({
      name: "journey.update",
      patch: { title: "新标题" },
    })
  })
  it("renames from the summary and reads the journey once on a conflict", async () => {
    const get = vi.fn().mockResolvedValue({ ...journey, revision: 4 })
    const command = vi
      .fn()
      .mockResolvedValueOnce({
        journey: { ...journey, revision: 2, title: "First" },
      })
      .mockRejectedValueOnce(
        new RecordingApiError("conflict", 409, "REVISION_CONFLICT")
      )
      .mockResolvedValueOnce({
        journey: { ...journey, revision: 5, title: "Second" },
      })
    const session = createLibrarySession(apiWith({ get, command }), {
      journeys: [
        {
          ...journey,
          coverUrl: null,
          eventCount: 0,
          photoCount: 0,
          startDate: null,
          endDate: null,
        },
      ],
      photos: [],
    })

    await session.rename(journey.id, "First")
    expect(get).not.toHaveBeenCalled()
    await session.rename(journey.id, "Second")
    expect(get).toHaveBeenCalledOnce()
    expect(
      command.mock.calls.map(([, input]) => input.expectedRevision)
    ).toEqual([1, 2, 4])
    expect(session.getState().journeys[0]).toMatchObject({
      title: "Second",
      revision: 5,
    })
  })
  it("computes photo order from the queue's current snapshot", async () => {
    const photos = ["a", "b", "c"].map((assetId) => ({
      assetId,
      caption: assetId,
      isCover: assetId === "a",
      url: "",
      location: null,
      canEdit: true,
      source: { userId: "owner", name: "Owner", image: null },
    }))
    const value = {
      ...journey,
      events: [
        {
          id: "event",
          title: "",
          body: "",
          category: "VISIT" as const,
          date: "2026-11-14",
          time: null,
          timeZone: null,
          location: null,
          photos,
          receipts: [],
          canEdit: true,
          canRemove: true,
          source: { userId: "owner", name: "Owner", image: null },
          createdAt: journey.createdAt,
          updatedAt: journey.updatedAt,
        },
      ],
    }
    const command = vi.fn().mockResolvedValue({ journey: value })
    const store = createRecordingStore(
      journey.id,
      apiWith({ get: vi.fn().mockResolvedValue(value), command })
    )
    await store.getState().load()
    await createPhotoActions(store, "event").reorder(2, 0)
    expect(command.mock.calls[0][1].command).toEqual({
      name: "photos.set",
      eventId: "event",
      photos: [
        { assetId: "c", caption: "c" },
        { assetId: "a", caption: "a" },
        { assetId: "b", caption: "b" },
      ],
      coverAssetId: "c",
    })
  })
  it("preserves provider-managed login navigation and exposes invitation reauthentication", async () => {
    const login = vi
      .fn()
      .mockResolvedValue({ error: null, data: { redirect: true } })
    expect(
      await authenticate(
        { login, register: vi.fn(), signOut: vi.fn() },
        { mode: "login", email: "a@example.test", password: "secret" }
      )
    ).toEqual({ redirecting: true })
    const invitation = createInvitationActions("token", {
      invitation: vi.fn(),
      acceptInvitation: vi
        .fn()
        .mockRejectedValue(new RecordingApiError("expired", 401)),
    })
    expect(await invitation.accept()).toEqual({ kind: "login" })
  })
})

it("does not revive a disposed journey when a draft completion calls load", async () => {
  const get = vi.fn().mockResolvedValue(journey)
  const command = vi.fn()
  const store = createRecordingStore(journey.id, apiWith({ get, command }))
  await store.getState().load()
  store.getState().dispose()
  await store.getState().load()
  expect(get).toHaveBeenCalledOnce()
  await expect(
    store
      .getState()
      .mutate({ name: "journey.update", patch: { title: "late" } })
  ).rejects.toThrow("已关闭")
  expect(command).not.toHaveBeenCalled()
  store.getState().activate()
  await store.getState().load()
  expect(get).toHaveBeenCalledTimes(2)
})
