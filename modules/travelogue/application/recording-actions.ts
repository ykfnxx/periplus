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
        const result = await store.getState().mutate(
          (journey, superseded) => {
            const sameProposal =
              superseded?.planningSelection &&
              options?.planningSelection &&
              superseded.planningSelection.messageId ===
                options.planningSelection.messageId &&
              superseded.planningSelection.groupId ===
                options.planningSelection.groupId &&
              journey.revision === superseded.expectedRevision + 1
            if (journey.revision !== revision && !sameProposal)
              throw new Error(
                operations.length
                  ? "行程已有其他修改，请重新规划。"
                  : "行程已更新，无法撤销这次调整。"
              )
            const revertToRevision = sameProposal
              ? (options?.revertToRevision ?? superseded.expectedRevision)
              : options?.revertToRevision
            return revertToRevision === undefined
              ? { name: "journey.batch", operations }
              : {
                  name: "journey.batch",
                  operations,
                  revertToRevision,
                }
          },
          key,
          options?.planningSelection,
          { supersedeUncertain: true }
        )
        return result.journey.revision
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
        const planned = current.events.filter(
          (entry) => entry.stage === "PLANNED"
        )
        if (
          store
            .getState()
            .uploads.some((upload) =>
              planned.some((entry) => entry.id === upload.eventId)
            )
        )
          throw new Error("请先处理计划中的待上传照片。")
        return {
          name: "journey.batch",
          operations: [
            ...planned.map((entry) => ({
              name: "event.remove" as const,
              eventId: entry.id,
            })),
            { name: "journey.update", patch },
          ],
        }
      }),
  }
}
