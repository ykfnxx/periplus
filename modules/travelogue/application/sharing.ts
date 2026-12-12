import { zh } from "@/lib/i18n/messages/zh-CN"
import { createStore } from "zustand/vanilla"
import { operationId } from "./operation-id"
import type {
  ShareStatus,
  SharePreview,
  ShareWrite,
  ShareRevoke,
} from "@/modules/domain/contracts/sharing"
import { RecordingApiError, type RecordingApi } from "../ports"
type Pending =
  | { kind: "publish"; input: ShareWrite }
  | { kind: "revoke"; input: ShareRevoke }
export function createSharingSession(
  journeyId: string,
  initialStatus: ShareStatus,
  initialPreview: SharePreview,
  api: RecordingApi
) {
  let fullPreview = initialPreview
  function previewFor(includeCosts: boolean): SharePreview {
    if (includeCosts) return fullPreview
    return {
      ...fullPreview,
      includeCosts: false,
      document: {
        ...fullPreview.document,
        events: fullPreview.document.events.map((event) => ({
          ...event,
          costs: [],
        })),
      },
    }
  }
  const state = createStore(() => ({
    status: initialStatus,
    preview: previewFor(initialStatus.includeCosts),
    includeCosts: initialStatus.includeCosts,
    busy: false,
    loading: false,
    pending: null as Pending | null,
    error: "",
    notice: "",
  }))
  let previewRequest: AbortController | null = null
  const setLoading = (loading: boolean) => state.setState({ loading })
  const setError = (error: string) => state.setState({ error })
  const setPreview = (preview: SharePreview) => state.setState({ preview })
  const setStatus = (status: ShareStatus) => state.setState({ status })
  const setPending = (pending: Pending | null) => state.setState({ pending })
  const setNotice = (notice: string) => state.setState({ notice })
  const setBusy = (busy: boolean) => state.setState({ busy })
  async function refresh() {
    previewRequest?.abort()
    const controller = new AbortController()
    previewRequest = controller
    setError("")
    setLoading(true)
    try {
      const [current, next] = await Promise.all([
        api.shareStatus(journeyId),
        api.sharePreview(journeyId, true, controller.signal),
      ])
      if (controller.signal.aborted) return false
      fullPreview = next
      setStatus(current)
      setPreview(previewFor(state.getState().includeCosts))
      return true
    } catch (cause) {
      if (!controller.signal.aborted)
        setError(
          cause instanceof Error ? cause.message : zh.cannotRefreshTryAgain
        )
      return false
    } finally {
      if (!controller.signal.aborted) setLoading(false)
    }
  }
  const send = (mutation: Pending) =>
    mutation.kind === "publish"
      ? api.publishShare(journeyId, mutation.input)
      : api.revokeShare(journeyId, mutation.input)
  async function perform(mutation: Pending) {
    setBusy(true)
    setError("")
    setNotice("")
    try {
      setStatus(await send(mutation))
      setPending(null)
      setNotice(
        mutation.kind === "publish" ? zh.journalPublished : zh.sharingStopped
      )
    } catch (cause) {
      if (
        cause instanceof RecordingApiError &&
        (cause.status < 500 || cause.code === "STORAGE_UNAVAILABLE")
      ) {
        setPending(null)
        setError(cause.message)
        if (cause.status === 409 && (await refresh()))
          setNotice(zh.reviewLatestPreview)
      } else {
        // A failed response can hide a committed publication. Retain this exact
        // request until the server confirms it; never mint a replacement key.
        setPending(mutation)
        setError(zh.confirmWhenOnline)
      }
    } finally {
      setBusy(false)
    }
  }
  async function confirmPending() {
    const { pending } = state.getState()
    if (!pending) return
    setBusy(true)
    setError("")
    try {
      const current = await api.shareStatus(journeyId)
      setStatus(current)
      if (
        current.lastMutationId === pending.input.idempotencyKey ||
        (pending.kind === "revoke" && !current.url)
      ) {
        setPending(null)
        setNotice(current.url ? zh.publicationConfirmed : zh.stopConfirmed)
      } else if (current.version === pending.input.expectedShareVersion) {
        await perform(pending)
      } else {
        setPending(null)
        setNotice(zh.shareChanged)
        await refresh()
      }
    } catch {
      setError(zh.retryConfirmation)
    } finally {
      setBusy(false)
    }
  }
  async function publish() {
    const { status, preview, includeCosts } = state.getState()
    await perform({
      kind: "publish",
      input: {
        expectedRevision: preview.revision,
        expectedShareVersion: status.version,
        includeCosts,
        idempotencyKey: operationId(),
      },
    })
  }

  return {
    getState: state.getState,
    subscribe: state.subscribe,
    refresh,
    publish,
    confirmPending,
    setNotice,
    changeCosts(value: boolean) {
      state.setState({ includeCosts: value, preview: previewFor(value) })
    },
    stop() {
      return perform({
        kind: "revoke",
        input: {
          expectedShareVersion: state.getState().status.version,
          idempotencyKey: operationId(),
        },
      })
    },
    dispose() {
      previewRequest?.abort()
    },
  }
}
