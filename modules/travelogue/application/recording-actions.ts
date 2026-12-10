import type { PlanEdits } from "@/modules/agent/ports"
import type { RecordingActions } from "../contracts"
import type { JourneySnapshot } from "@/modules/domain/contracts"
import type { RecordingStore } from "./recording-session"
export function createRecordingActions(
  store: RecordingStore
): RecordingActions & { planEdits: PlanEdits } {
  return {
    planEdits: {
      async apply(revision, operations, key, options) {
        try {
          const result = await store.getState().mutate(
            (journey) => {
              if (journey.revision !== revision)
                throw new Error(
                  operations.length
                    ? "行程已有其他修改，请重新规划。"
                    : "行程已更新，无法撤销这次调整。"
                )
              return options?.revertToRevision === undefined
                ? { name: "journey.batch", operations }
                : {
                    name: "journey.batch",
                    operations,
                    revertToRevision: options.revertToRevision,
                  }
            },
            key,
            options?.planningSelection,
            { supersedeUncertain: true }
          )
          if (options?.planningSelection && result.committedSelection === undefined)
            throw new Error("未收到规划选项状态，请重新打开规划。")
          return {
            revision: result.journey.revision,
            committedSelection: result.committedSelection ?? null,
          }
        } catch (cause) {
          if (store.getState().conflict) {
            await store.getState().load()
            throw new Error(
              operations.length
                ? "行程已有其他修改，请重新规划。"
                : "行程已更新，无法撤销这次调整。"
            )
          }
          throw cause
        }
      },
    },
    load: () => store.getState().load(),
    async removeEvent(eventId: string) {
      if (
        store.getState().uploads.some((upload) => upload.eventId === eventId)
      ) {
        const error = "请先完成或取消这段记录的待上传照片。"
        store.setState({ error })
        throw new Error(error)
      }
      return store.getState().mutate({ name: "event.remove", eventId })
    },
    readRevision: store.getState().readRevision,
    arrive: (eventId) =>
      store.getState().mutate({
        name: "event.update",
        eventId,
        patch: { stage: "RECORDED" },
      }),
    async skip(eventId) {
      const result = await store.getState().mutate((journey) => {
        if (
          store.getState().uploads.some((upload) => upload.eventId === eventId)
        )
          throw new Error("请先处理这段计划的待上传照片。")
        if (
          journey.events.find((event) => event.id === eventId)?.stage !==
          "PLANNED"
        )
          throw new Error("这段计划已有变更，请重新读取。")
        return { name: "event.remove", eventId }
      })
      return result.journey.revision
    },
    undo: (revision) =>
      store.getState().mutate((current) => {
        if (revision <= 1 || current.revision !== revision)
          throw new Error("行程已更新，无法撤销这次调整。")
        return { name: "journey.revert", targetRevision: revision - 1 }
      }),
    moveEvent: (eventId: string, afterEventId: string | null) =>
      store.getState().mutate({ name: "event.move", eventId, afterEventId }),
    saveJourney: (
      patch: Pick<JourneySnapshot, "title" | "description" | "status">,
      cleanupRevision?: number
    ) =>
      store.getState().mutate((current) => {
        if (cleanupRevision === undefined)
          return { name: "journey.update", patch }
        if (current.revision !== cleanupRevision)
          throw new Error("行程已更新，请核对剩余计划后再结束。")
        const pendingEventIds = new Set(
          store.getState().uploads.map((upload) => upload.eventId)
        )
        if (
          current.events.some(
            (event) =>
              event.stage === "PLANNED" && pendingEventIds.has(event.id)
          )
        )
          throw new Error("请先处理计划中的待上传照片。")
        return {
          name: "journey.finish",
          title: patch.title,
          description: patch.description,
        }
      }),
  }
}
